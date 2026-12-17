// SPDX-License-Identifier: MIT
pragma solidity ^0.8.31;

import {Math} from "@openzeppelin/contracts/utils/math/Math.sol";
import {Campaign} from "../../src/Campaign.sol";
import {CampaignFactory} from "../../src/CampaignFactory.sol";
import {MatchingRound} from "../../src/MatchingRound.sol";
import {SupporterNFT} from "../../src/SupporterNFT.sol";
import {CrowdfundMath} from "../../src/libraries/CrowdfundMath.sol";
import {MockV3Aggregator} from "../../src/mocks/MockV3Aggregator.sol";

/// A backer controlled by the harness. Campaigns use msg.sender (contributions, votes, refunds), so
/// each backer must be its own contract. If `reenter` is set, it tries to call `refund()` again on
/// the campaign that pays it, like an attacker (the result of the second call is ignored).
contract Backer {
    address internal immutable harness;
    bool public reenter;

    constructor(bool reenter_) payable {
        harness = msg.sender;
        reenter = reenter_;
    }

    function exec(address target, uint256 value, bytes calldata data) external returns (bool ok) {
        require(msg.sender == harness, "only harness");
        (ok,) = target.call{value: value}(data);
    }

    receive() external payable {
        if (reenter) {
            reenter = false; // one attempt per payment
            (bool ignored,) = msg.sender.call(abi.encodeCall(Campaign.refund, ()));
            ignored;
            reenter = true;
        }
    }
}

/// @notice The setup and the actions shared by the two Echidna harnesses below: the factory, a funded
///         matching round, two campaigns in it (3 milestones and a single tranche) and three backers,
///         the third of which tries re-entrancy on every refund. The harness is the creator of the
///         campaigns and the owner of the round. Echidna calls the public functions in random order,
///         with random arguments, and moves time forward between calls (maxTimeDelay in echidna.yaml).
///
///         The ghost variables record what the contracts promised to pay (refundableOf, matchingOf,
///         the cancelled-matching formula) before each payment; the properties compare them with
///         the real ether balances.
///
///         After each action, `_check` states what that call must have done. It is an `assert` only
///         in the assertion harness: in property mode a failed assert would revert the transaction,
///         and with it the bug, before the echidna_* properties could see it.
abstract contract CommunityFundBase {
    uint256 internal constant VOTING = 1 days;
    uint256 internal constant TIMEOUT = 3 days;
    uint256 internal constant ROUND = 1 days;
    uint256 internal constant CLAIM_PERIOD = 3 days;
    uint256 internal constant CAMPAIGN_DURATION = 2 days;

    CampaignFactory internal immutable factory;
    MatchingRound internal immutable round;
    SupporterNFT internal immutable nft;
    Campaign[2] internal campaigns;
    Backer[3] internal backers;

    // ghost variables
    mapping(address campaign => uint256) internal ghostRefunded;
    mapping(address campaign => uint256) internal ghostZeroed;
    mapping(address campaign => uint256) internal ghostReturned;
    mapping(address campaign => uint256) internal ghostForwarded;
    mapping(address campaign => mapping(address backer => uint256)) internal ghostRecorded;
    uint256 internal ghostClaimed;
    uint256 internal ghostRoundReturned;
    uint256 internal ghostReclaimed;

    /// The deployer gives the harness its ether (balanceContract in echidna.yaml).
    constructor() payable {
        factory = new CampaignFactory(VOTING, TIMEOUT, new MockV3Aggregator(8, 3000e8), 1 hours);
        nft = factory.nft();
        round = MatchingRound(factory.startRound(ROUND, CLAIM_PERIOD));
        round.fund{value: 3 ether}();

        Campaign.MilestoneInput[] memory three = new Campaign.MilestoneInput[](3);
        three[0] = Campaign.MilestoneInput("Advance", 3000);
        three[1] = Campaign.MilestoneInput("Build", 3000);
        three[2] = Campaign.MilestoneInput("Finish", 4000);
        Campaign.MilestoneInput[] memory one = new Campaign.MilestoneInput[](1);
        one[0] = Campaign.MilestoneInput("Everything", 10_000);
        campaigns[0] = Campaign(payable(factory.createCampaign("Library", "", "", 4 ether, CAMPAIGN_DURATION, three)));
        campaigns[1] = Campaign(payable(factory.createCampaign("Concert", "", "", 2 ether, CAMPAIGN_DURATION, one)));

        backers[0] = new Backer{value: 100 ether}(false);
        backers[1] = new Backer{value: 100 ether}(false);
        backers[2] = new Backer{value: 100 ether}(true);
    }

    /// Receives the tranches (creator) and the leftover of the round (owner).
    receive() external payable {}

    /// What an action must have done; see the comment of the contract.
    function _check(bool ok) internal virtual;

    // ------------------------------------------------------------------ actions: backers

    function contribute(uint8 campaignSeed, uint8 backerSeed, uint256 amount, bool direct) public {
        Campaign c = campaigns[campaignSeed % 2];
        Backer b = backers[backerSeed % 3];
        amount = 1 + (amount % 5 ether);
        if (address(b).balance < amount) return;

        bool roundOpen = round.isOpen();
        uint256 contributedBefore = c.contributions(address(b));
        uint256 raisedBefore = c.raised();
        uint256 nftsBefore = nft.balanceOf(address(b));

        bytes memory data = direct ? bytes("") : abi.encodeCall(Campaign.contribute, ());
        if (!b.exec(address(c), amount, data)) return;

        if (roundOpen) ghostRecorded[address(c)][address(b)] += amount;
        _check(c.contributions(address(b)) == contributedBefore + amount);
        _check(c.raised() == raisedBefore + amount);
        // the first contribution mints exactly one Supporter NFT, the next ones none
        _check(nft.balanceOf(address(b)) == nftsBefore + (contributedBefore == 0 ? 1 : 0));
    }

    function vote(uint8 campaignSeed, uint8 backerSeed, bool approve) public {
        Campaign c = campaigns[campaignSeed % 2];
        Backer b = backers[backerSeed % 3];
        uint256 index = c.claimedCount();
        if (index >= c.milestoneCount()) return;
        Campaign.Milestone memory before = c.getMilestones()[index];

        if (!b.exec(address(c), 0, abi.encodeCall(Campaign.vote, (approve)))) return;

        // the vote weighs exactly the contribution, and counts once
        Campaign.Milestone memory afterVote = c.getMilestones()[index];
        uint256 weight = c.contributions(address(b));
        _check(weight > 0);
        _check(afterVote.yesWeight == before.yesWeight + (approve ? weight : 0));
        _check(afterVote.noWeight == before.noWeight + (approve ? 0 : weight));
        _check(!b.exec(address(c), 0, abi.encodeCall(Campaign.vote, (approve))));
    }

    function refund(uint8 campaignSeed, uint8 backerSeed) public {
        Campaign c = campaigns[campaignSeed % 2];
        Backer b = backers[backerSeed % 3];
        uint256 promised = c.refundableOf(address(b));
        uint256 cleared = c.contributions(address(b));
        uint256 balanceBefore = address(b).balance;

        if (!b.exec(address(c), 0, abi.encodeCall(Campaign.refund, ()))) return;

        ghostRefunded[address(c)] += promised;
        ghostZeroed[address(c)] += cleared;
        // paid exactly what was promised, once (also for the backer that tries re-entrancy)
        _check(address(b).balance == balanceBefore + promised);
        _check(c.contributions(address(b)) == 0);
        _check(!b.exec(address(c), 0, abi.encodeCall(Campaign.refund, ())));
    }

    function sponsor(uint8 backerSeed, uint256 amount) public {
        Backer b = backers[backerSeed % 3];
        amount = 1 + (amount % 5 ether);
        if (address(b).balance < amount) return;
        uint256 poolBefore = round.pool();
        if (!b.exec(address(round), amount, abi.encodeCall(MatchingRound.fund, ()))) return;
        _check(round.pool() == poolBefore + amount);
    }

    // ------------------------------------------------------------------ actions: creator

    function requestVote(uint8 campaignSeed) public {
        try campaigns[campaignSeed % 2].requestMilestoneVote("ipfs://proof") {} catch {}
    }

    function claimMilestone(uint8 campaignSeed) public {
        Campaign c = campaigns[campaignSeed % 2];
        uint256 index = c.claimedCount();
        uint256 balanceBefore = address(this).balance;
        uint256 releasedBefore = c.released();

        try c.claimMilestone() {
            uint256 paid = address(this).balance - balanceBefore;
            _check(c.claimedCount() == index + 1);
            _check(c.released() == releasedBefore + paid);
            _check(c.released() <= c.totalFunds());
            // the last tranche takes the rest: the creator got everything
            if (index + 1 == c.milestoneCount()) _check(c.released() == c.totalFunds());
        } catch {}
    }

    // ------------------------------------------------------------------ actions: anyone

    function claimMatching(uint8 campaignSeed) public {
        Campaign c = campaigns[campaignSeed % 2];
        uint256 promised = round.matchingOf(address(c));
        bool completed = c.state() == Campaign.State.Completed;
        uint256 matchingBefore = c.matchingFunds();

        try round.claimMatching(address(c)) {
            ghostClaimed += promised;
            if (completed) ghostForwarded[address(c)] += promised;
            _check(c.matchingFunds() == matchingBefore + promised);
        } catch {}
    }

    function returnMatching(uint8 campaignSeed) public {
        Campaign c = campaigns[campaignSeed % 2];
        uint256 total = c.totalFunds();
        uint256 promised = total == 0 ? 0 : Math.mulDiv(c.matchingFunds(), total - c.released(), total);

        try c.returnMatching() {
            ghostReturned[address(c)] += promised;
            ghostRoundReturned += promised;
        } catch {}
    }

    function reclaimLeftover() public {
        uint256 balance = address(round).balance;
        try round.reclaimLeftover() {
            ghostReclaimed += balance;
            _check(address(round).balance == 0);
        } catch {}
    }

    // ------------------------------------------------------------------ properties: campaigns

    /// Every wei is accounted for: contributions + matching - tranches - refunds - matching sent back.
    function echidna_campaign_accounting() public view returns (bool) {
        for (uint256 i = 0; i < 2; ++i) {
            Campaign c = campaigns[i];
            uint256 out = c.released() + ghostRefunded[address(c)] + ghostReturned[address(c)];
            if (address(c).balance + out != c.totalFunds()) return false;
        }
        return true;
    }

    /// The campaign can always pay every refund it promises, and the matching it owes the round.
    function echidna_refunds_covered() public view returns (bool) {
        for (uint256 i = 0; i < 2; ++i) {
            Campaign c = campaigns[i];
            uint256 owed;
            for (uint256 j = 0; j < 3; ++j) {
                owed += c.refundableOf(address(backers[j]));
            }
            uint256 total = c.totalFunds();
            if (c.state() == Campaign.State.Cancelled && !c.matchingReturned() && total != 0) {
                owed += Math.mulDiv(c.matchingFunds(), total - c.released(), total);
            }
            if (address(c).balance < owed) return false;
        }
        return true;
    }

    /// `released` is the sum of the tranches (plus matching that came after the last one), never
    /// more than the campaign received.
    function echidna_tranches_add_up() public view returns (bool) {
        for (uint256 i = 0; i < 2; ++i) {
            Campaign c = campaigns[i];
            Campaign.Milestone[] memory ms = c.getMilestones();
            uint256 sum = ghostForwarded[address(c)];
            for (uint256 j = 0; j < ms.length; ++j) {
                sum += ms[j].released;
            }
            if (sum != c.released() || c.released() > c.totalFunds()) return false;
        }
        return true;
    }

    /// Once every tranche is paid, nothing stays locked in the campaign.
    function echidna_completed_holds_nothing() public view returns (bool) {
        for (uint256 i = 0; i < 2; ++i) {
            if (campaigns[i].state() == Campaign.State.Completed && address(campaigns[i]).balance != 0) {
                return false;
            }
        }
        return true;
    }

    /// The contributions add up to `raised` (a refund clears the contribution, not `raised`).
    function echidna_contributions_add_up() public view returns (bool) {
        for (uint256 i = 0; i < 2; ++i) {
            Campaign c = campaigns[i];
            uint256 sum = ghostZeroed[address(c)];
            for (uint256 j = 0; j < 3; ++j) {
                sum += c.contributions(address(backers[j]));
            }
            if (sum != c.raised()) return false;
        }
        return true;
    }

    /// No milestone gets more votes than was raised.
    function echidna_votes_within_raised() public view returns (bool) {
        for (uint256 i = 0; i < 2; ++i) {
            Campaign.Milestone[] memory ms = campaigns[i].getMilestones();
            for (uint256 j = 0; j < ms.length; ++j) {
                if (ms[j].yesWeight + ms[j].noWeight > campaigns[i].raised()) return false;
            }
        }
        return true;
    }

    // ------------------------------------------------------------------ properties: matching round

    /// The incremental update (no loops) equals the quadratic formula recomputed over all backers.
    function echidna_quadratic_incremental() public view returns (bool) {
        uint256 totalScore;
        for (uint256 i = 0; i < 2; ++i) {
            address c = address(campaigns[i]);
            (,, uint256 sumSqrt, uint256 sumContrib, uint256 score) = round.projects(c);
            uint256 expectedSqrt;
            uint256 expectedContrib;
            for (uint256 j = 0; j < 3; ++j) {
                uint256 given = round.contributionOf(c, address(backers[j]));
                if (given != ghostRecorded[c][address(backers[j])]) return false;
                expectedSqrt += Math.sqrt(given);
                expectedContrib += given;
            }
            if (sumSqrt != expectedSqrt || sumContrib != expectedContrib) return false;
            if (score != CrowdfundMath.quadraticScore(expectedSqrt, expectedContrib)) return false;
            totalScore += score;
        }
        return round.totalScore() == totalScore;
    }

    /// The shares never exceed the pool.
    function echidna_matching_within_pool() public view returns (bool) {
        return round.matchingOf(address(campaigns[0])) + round.matchingOf(address(campaigns[1])) <= round.pool();
    }

    /// pool - matching paid + matching sent back - leftover reclaimed = the balance of the round.
    function echidna_round_accounting() public view returns (bool) {
        return address(round).balance + ghostClaimed + ghostReclaimed == round.pool() + ghostRoundReturned;
    }
}

/// @notice Property mode: after each transaction, every `echidna_*` function must return true.
///           echidna . --contract CommunityFundEchidna --config echidna.yaml
contract CommunityFundEchidna is CommunityFundBase {
    constructor() payable {}

    function _check(bool) internal pure override {}
}

/// @notice Assertion mode: the checks after each action are `assert`s (the echidna_* functions are
///         ignored in this mode).
///           echidna . --contract CommunityFundAssertEchidna --config echidna-assertion.yaml
contract CommunityFundAssertEchidna is CommunityFundBase {
    constructor() payable {}

    function _check(bool ok) internal pure override {
        assert(ok);
    }
}

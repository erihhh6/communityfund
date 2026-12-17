// SPDX-License-Identifier: MIT
pragma solidity ^0.8.31;

import {Test} from "forge-std/Test.sol";
import {Math} from "@openzeppelin/contracts/utils/math/Math.sol";
import {Campaign} from "../../src/Campaign.sol";
import {CampaignFactory} from "../../src/CampaignFactory.sol";
import {MatchingRound} from "../../src/MatchingRound.sol";
import {SupporterNFT} from "../../src/SupporterNFT.sol";
import {CrowdfundMath} from "../../src/libraries/CrowdfundMath.sol";
import {MockV3Aggregator} from "../../src/mocks/MockV3Aggregator.sol";

/// A backer that is a contract and, like an attacker, calls `refund()` again when it is paid (the
/// result of the second call is ignored, so the first one still goes through).
contract ReentrantBacker {
    bool internal entered;

    receive() external payable {
        if (!entered) {
            entered = true;
            (bool ignored,) = msg.sender.call(abi.encodeCall(Campaign.refund, ()));
            ignored;
            entered = false;
        }
    }
}

/// @notice The Handler is the only contract called by the invariant fuzzer of Foundry. Each function
///         picks one of the two campaigns and one of three backers (the third is a contract that tries
///         re-entrancy on refunds), and does what a real user could do: contribute, vote, claim a
///         tranche, ask for a refund, claim or return matching, sponsor the round, or let time pass.
///         Amounts are bounded so that most calls succeed. A call that reverts is discarded together
///         with its ghost updates.
///
///         The ghost variables record what the contracts *promised* to pay (refundableOf, matchingOf,
///         the cancelled-matching formula) before each payment; the invariants then compare them with
///         the real ether balances.
contract CommunityFundHandler is Test {
    MatchingRound public immutable round;
    SupporterNFT public immutable nft;
    address public immutable creator;
    address public immutable roundOwner;
    address public immutable sponsor = makeAddr("sponsor");

    Campaign[2] internal _campaigns;
    // two plain accounts and an attacker contract
    address[3] internal _users = [makeAddr("backer0"), makeAddr("backer1"), address(new ReentrantBacker())];

    // ghost variables, per campaign
    mapping(address campaign => uint256) public ghostRefunded; // paid to backers
    mapping(address campaign => uint256) public ghostZeroed; // contributions cleared by those refunds
    mapping(address campaign => uint256) public ghostReturned; // matching sent back to the round
    mapping(address campaign => uint256) public ghostForwarded; // matching paid straight to the creator
    mapping(address campaign => mapping(address backer => uint256)) public ghostRecorded; // given while the round was open
    mapping(address campaign => mapping(address backer => bool)) public ghostBacked;

    // ghost variables, for the round
    uint256 public ghostClaimed;
    uint256 public ghostRoundReturned;
    uint256 public ghostReclaimed;

    constructor(MatchingRound round_, SupporterNFT nft_, Campaign[2] memory campaigns_, address creator_, address roundOwner_) {
        round = round_;
        nft = nft_;
        _campaigns = campaigns_;
        creator = creator_;
        roundOwner = roundOwner_;
    }

    function campaign(uint256 i) external view returns (Campaign) {
        return _campaigns[i];
    }

    function user(uint256 i) external view returns (address) {
        return _users[i];
    }

    function _campaign(uint256 seed) internal view returns (Campaign) {
        return _campaigns[seed % 2];
    }

    function _user(uint256 seed) internal view returns (address) {
        return _users[seed % 3];
    }

    // ------------------------------------------------------------------ backers

    /// Through `contribute()` or, if `direct`, a plain transfer to `receive()`.
    function contribute(uint256 campaignSeed, uint256 userSeed, uint256 amount, bool direct) external {
        Campaign c = _campaign(campaignSeed);
        address u = _user(userSeed);
        if (c.state() != Campaign.State.Funding) return;
        amount = bound(amount, 1, 5 ether);
        bool roundOpen = round.isOpen();

        vm.deal(u, u.balance + amount);
        vm.prank(u);
        if (direct) {
            (bool ok,) = address(c).call{value: amount}("");
            require(ok, "direct transfer failed");
        } else {
            c.contribute{value: amount}();
        }

        if (roundOpen) ghostRecorded[address(c)][u] += amount;
        ghostBacked[address(c)][u] = true;
    }

    function vote(uint256 campaignSeed, uint256 userSeed, bool approve) external {
        Campaign c = _campaign(campaignSeed);
        vm.prank(_user(userSeed));
        c.vote(approve);
    }

    function refund(uint256 campaignSeed, uint256 userSeed) external {
        Campaign c = _campaign(campaignSeed);
        address u = _user(userSeed);
        uint256 promised = c.refundableOf(u);
        uint256 cleared = c.contributions(u);

        vm.prank(u);
        c.refund();

        ghostRefunded[address(c)] += promised;
        ghostZeroed[address(c)] += cleared;
    }

    // ------------------------------------------------------------------ creator

    function requestVote(uint256 campaignSeed) external {
        vm.prank(creator);
        _campaign(campaignSeed).requestMilestoneVote("ipfs://proof");
    }

    function claimMilestone(uint256 campaignSeed) external {
        vm.prank(creator);
        _campaign(campaignSeed).claimMilestone();
    }

    // ------------------------------------------------------------------ matching round

    function fundRound(uint256 amount) external {
        amount = bound(amount, 1, 5 ether);
        vm.deal(sponsor, sponsor.balance + amount);
        vm.prank(sponsor);
        round.fund{value: amount}();
    }

    /// Anyone can trigger it; the money always goes to the campaign.
    function claimMatching(uint256 campaignSeed) external {
        Campaign c = _campaign(campaignSeed);
        uint256 promised = round.matchingOf(address(c));
        bool completed = c.state() == Campaign.State.Completed;

        round.claimMatching(address(c));

        ghostClaimed += promised;
        if (completed) ghostForwarded[address(c)] += promised;
    }

    function returnMatching(uint256 campaignSeed) external {
        Campaign c = _campaign(campaignSeed);
        uint256 total = c.totalFunds();
        uint256 promised = total == 0 ? 0 : Math.mulDiv(c.matchingFunds(), total - c.released(), total);

        c.returnMatching();

        ghostReturned[address(c)] += promised;
        ghostRoundReturned += promised;
    }

    function reclaimLeftover() external {
        uint256 balance = address(round).balance;
        vm.prank(roundOwner);
        round.reclaimLeftover();
        ghostReclaimed += balance;
    }

    // ------------------------------------------------------------------ time

    /// Votes, deadlines and timeouts only move with time.
    function warp(uint256 seconds_) external {
        vm.warp(block.timestamp + bound(seconds_, 1 minutes, 12 hours));
    }
}

/// @notice Invariants of the whole system: the factory, a funded matching round and two campaigns in
///         it (a 3-milestone campaign and a single-tranche one). After every call of the Handler,
///         Foundry checks each `invariant_*` function.
///
///         forge test --match-contract CommunityFundInvariant
contract CommunityFundInvariantTest is Test {
    uint256 internal constant VOTING = 1 days;
    uint256 internal constant TIMEOUT = 3 days;
    uint256 internal constant ROUND = 1 days;
    uint256 internal constant CLAIM_PERIOD = 3 days;
    uint256 internal constant CAMPAIGN_DURATION = 2 days;

    CampaignFactory internal factory;
    MatchingRound internal round;
    SupporterNFT internal nft;
    CommunityFundHandler internal handler;
    Campaign[2] internal campaigns;

    /// @dev The test contract owns the factory, so it receives the leftover of the round.
    receive() external payable {}

    function setUp() public {
        factory = new CampaignFactory(VOTING, TIMEOUT, new MockV3Aggregator(8, 3000e8), 1 hours);
        nft = factory.nft();
        round = MatchingRound(factory.startRound(ROUND, CLAIM_PERIOD));
        round.fund{value: 3 ether}();

        address creator = makeAddr("creator");
        Campaign.MilestoneInput[] memory three = new Campaign.MilestoneInput[](3);
        three[0] = Campaign.MilestoneInput("Advance", 3000);
        three[1] = Campaign.MilestoneInput("Build", 3000);
        three[2] = Campaign.MilestoneInput("Finish", 4000);
        Campaign.MilestoneInput[] memory one = new Campaign.MilestoneInput[](1);
        one[0] = Campaign.MilestoneInput("Everything", 10_000);

        vm.startPrank(creator);
        campaigns[0] = Campaign(payable(factory.createCampaign("Library", "", "", 4 ether, CAMPAIGN_DURATION, three)));
        campaigns[1] = Campaign(payable(factory.createCampaign("Concert", "", "", 2 ether, CAMPAIGN_DURATION, one)));
        vm.stopPrank();

        handler = new CommunityFundHandler(round, nft, campaigns, creator, address(this));
        targetContract(address(handler)); // the fuzzer calls only the functions of the handler
    }

    // ------------------------------------------------------------------ campaigns

    /// Every wei is accounted for: what came in (contributions + matching) minus what went out
    /// (tranches, refunds, matching sent back) is exactly the balance.
    function invariant_campaignAccounting() public view {
        for (uint256 i = 0; i < 2; ++i) {
            Campaign c = campaigns[i];
            uint256 out = c.released() + handler.ghostRefunded(address(c)) + handler.ghostReturned(address(c));
            assertEq(address(c).balance + out, c.totalFunds(), "campaign balance does not add up");
        }
    }

    /// The creator never gets more than the campaign received.
    function invariant_releasedWithinFunds() public view {
        for (uint256 i = 0; i < 2; ++i) {
            assertLe(campaigns[i].released(), campaigns[i].totalFunds(), "released more than the total");
        }
    }

    /// `released` is the sum of the tranches, plus matching that arrived after the last tranche.
    function invariant_tranchesAddUpToReleased() public view {
        for (uint256 i = 0; i < 2; ++i) {
            Campaign c = campaigns[i];
            Campaign.Milestone[] memory ms = c.getMilestones();
            uint256 sum = handler.ghostForwarded(address(c));
            for (uint256 j = 0; j < ms.length; ++j) {
                sum += ms[j].released;
            }
            assertEq(sum, c.released(), "tranches do not add up to released");
            assertLe(c.claimedCount(), ms.length, "more tranches than milestones");
        }
    }

    /// Withdrawal pattern: the campaign can always pay every refund it promises, and the matching it
    /// still owes the round.
    function invariant_refundsCovered() public view {
        for (uint256 i = 0; i < 2; ++i) {
            Campaign c = campaigns[i];
            uint256 owed;
            for (uint256 j = 0; j < 3; ++j) {
                owed += c.refundableOf(handler.user(j));
            }
            uint256 total = c.totalFunds();
            if (c.state() == Campaign.State.Cancelled && !c.matchingReturned() && total != 0) {
                owed += Math.mulDiv(c.matchingFunds(), total - c.released(), total);
            }
            assertGe(address(c).balance, owed, "campaign cannot pay what it owes");
        }
    }

    /// Once every tranche is paid, nothing stays locked in the campaign.
    function invariant_completedHoldsNothing() public view {
        for (uint256 i = 0; i < 2; ++i) {
            if (campaigns[i].state() == Campaign.State.Completed) {
                assertEq(address(campaigns[i]).balance, 0, "completed campaign still holds ether");
            }
        }
    }

    /// The contributions of the backers add up to `raised` (refunds clear a contribution, not `raised`).
    function invariant_contributionsAddUp() public view {
        for (uint256 i = 0; i < 2; ++i) {
            Campaign c = campaigns[i];
            uint256 sum = handler.ghostZeroed(address(c));
            for (uint256 j = 0; j < 3; ++j) {
                sum += c.contributions(handler.user(j));
            }
            assertEq(sum, c.raised(), "contributions do not add up to raised");
        }
    }

    /// Each backer votes once with its contribution, so no milestone gets more votes than was raised.
    function invariant_votesWithinRaised() public view {
        for (uint256 i = 0; i < 2; ++i) {
            Campaign.Milestone[] memory ms = campaigns[i].getMilestones();
            for (uint256 j = 0; j < ms.length; ++j) {
                assertLe(ms[j].yesWeight + ms[j].noWeight, campaigns[i].raised(), "more votes than raised");
            }
        }
    }

    /// One Supporter NFT per campaign backed, and `backersCount` counts each backer once.
    function invariant_oneNftPerBacking() public view {
        uint256[2] memory backers;
        for (uint256 j = 0; j < 3; ++j) {
            address u = handler.user(j);
            uint256 backed;
            for (uint256 i = 0; i < 2; ++i) {
                if (handler.ghostBacked(address(campaigns[i]), u)) {
                    ++backed;
                    ++backers[i];
                }
            }
            assertEq(nft.balanceOf(u), backed, "wrong number of Supporter NFTs");
        }
        for (uint256 i = 0; i < 2; ++i) {
            assertEq(campaigns[i].backersCount(), backers[i], "wrong backersCount");
        }
    }

    // ------------------------------------------------------------------ matching round

    /// The incremental update of the round (no loops) gives the same result as recomputing the
    /// quadratic formula from scratch over all backers.
    function invariant_quadraticIncremental() public view {
        uint256 totalScore;
        for (uint256 i = 0; i < 2; ++i) {
            address c = address(campaigns[i]);
            (, , uint256 sumSqrt, uint256 sumContrib, uint256 score) = round.projects(c);
            uint256 expectedSqrt;
            uint256 expectedContrib;
            for (uint256 j = 0; j < 3; ++j) {
                uint256 given = round.contributionOf(c, handler.user(j));
                assertEq(given, handler.ghostRecorded(c, handler.user(j)), "round recorded a wrong amount");
                expectedSqrt += Math.sqrt(given);
                expectedContrib += given;
            }
            assertEq(sumSqrt, expectedSqrt, "sumSqrt differs from the full recomputation");
            assertEq(sumContrib, expectedContrib, "sumContrib differs from the full recomputation");
            assertEq(score, CrowdfundMath.quadraticScore(expectedSqrt, expectedContrib), "wrong score");
            totalScore += score;
        }
        assertEq(round.totalScore(), totalScore, "totalScore is not the sum of the scores");
    }

    /// The shares never exceed the pool (they are rounded down).
    function invariant_matchingWithinPool() public view {
        uint256 sum = round.matchingOf(address(campaigns[0])) + round.matchingOf(address(campaigns[1]));
        assertLe(sum, round.pool(), "matching shares exceed the pool");
    }

    /// The round holds exactly: pool - matching paid out + matching sent back - leftover reclaimed.
    function invariant_roundAccounting() public view {
        assertEq(
            address(round).balance + handler.ghostClaimed() + handler.ghostReclaimed(),
            round.pool() + handler.ghostRoundReturned(),
            "round balance does not add up"
        );
    }
}

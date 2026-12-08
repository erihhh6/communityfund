// SPDX-License-Identifier: MIT
pragma solidity ^0.8.31;

import {Test} from "forge-std/Test.sol";
import {Ownable} from "@openzeppelin/contracts/access/Ownable.sol";
import {Math} from "@openzeppelin/contracts/utils/math/Math.sol";
import {Campaign} from "../src/Campaign.sol";
import {CampaignFactory} from "../src/CampaignFactory.sol";
import {MatchingRound} from "../src/MatchingRound.sol";
import {CrowdfundMath} from "../src/libraries/CrowdfundMath.sol";
import {MockV3Aggregator} from "../src/mocks/MockV3Aggregator.sol";

contract MatchingRoundTest is Test {
    CampaignFactory internal factory;
    MatchingRound internal round;

    address internal creator = makeAddr("creator");
    address internal sponsor = makeAddr("sponsor");
    address internal alice = makeAddr("alice");
    address internal bob = makeAddr("bob");

    uint256 internal constant VOTING = 2 days;
    uint256 internal constant TIMEOUT = 10 days;
    uint256 internal constant ROUND = 1 days;
    uint256 internal constant CLAIM_PERIOD = 3 days;
    uint256 internal constant CAMPAIGN_DURATION = 2 days;

    /// @dev The test contract is the factory owner, so it receives the leftover.
    receive() external payable {}

    function setUp() public {
        factory = new CampaignFactory(VOTING, TIMEOUT, new MockV3Aggregator(8, 3000e8), 1 hours);
        round = MatchingRound(factory.startRound(ROUND, CLAIM_PERIOD));
        vm.deal(sponsor, 100 ether);
        vm.deal(alice, 100 ether);
        vm.deal(bob, 100 ether);
    }

    // ------------------------------------------------------------------ helpers

    function _one() internal pure returns (Campaign.MilestoneInput[] memory list) {
        list = new Campaign.MilestoneInput[](1);
        list[0] = Campaign.MilestoneInput("Everything", 10_000);
    }

    /// @dev 30% advance, 70% after a vote.
    function _two() internal pure returns (Campaign.MilestoneInput[] memory list) {
        list = new Campaign.MilestoneInput[](2);
        list[0] = Campaign.MilestoneInput("Advance", 3000);
        list[1] = Campaign.MilestoneInput("Rest", 7000);
    }

    function _create(uint256 goal, Campaign.MilestoneInput[] memory milestones) internal returns (Campaign) {
        vm.prank(creator);
        return Campaign(payable(factory.createCampaign("T", "", "", goal, CAMPAIGN_DURATION, milestones)));
    }

    function _donate(Campaign c, address backer, uint256 amount) internal {
        vm.deal(backer, backer.balance + amount);
        vm.prank(backer);
        c.contribute{value: amount}();
    }

    /// @dev `count` distinct backers, each giving `amount`.
    function _donateMany(Campaign c, string memory prefix, uint256 count, uint256 amount) internal {
        for (uint256 i = 0; i < count; i++) {
            _donate(c, makeAddr(string.concat(prefix, vm.toString(i))), amount);
        }
    }

    function _fund(uint256 amount) internal {
        vm.prank(sponsor);
        round.fund{value: amount}();
    }

    function _endRound() internal {
        vm.warp(round.endTime());
    }

    // ------------------------------------------------------------------ startRound

    function test_StartRound() public view {
        assertEq(address(factory.currentRound()), address(round));
        assertEq(factory.getRounds().length, 1);
        assertEq(round.owner(), address(this));
        assertEq(round.factory(), address(factory));
        assertEq(round.endTime(), block.timestamp + ROUND);
        assertEq(round.claimDeadline(), block.timestamp + ROUND + CLAIM_PERIOD);
        assertTrue(round.isOpen());
    }

    function test_StartRound_EmitsEvent() public {
        _endRound();
        address expected = vm.computeCreateAddress(address(factory), vm.getNonce(address(factory)));
        vm.expectEmit(true, false, false, true, address(factory));
        emit CampaignFactory.RoundStarted(expected, block.timestamp + ROUND, block.timestamp + ROUND + CLAIM_PERIOD);
        factory.startRound(ROUND, CLAIM_PERIOD);
        assertEq(factory.getRounds().length, 2);
    }

    function test_RevertWhen_StartRoundByNonOwner() public {
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(Ownable.OwnableUnauthorizedAccount.selector, alice));
        factory.startRound(ROUND, CLAIM_PERIOD);
    }

    function test_RevertWhen_StartRoundWhileOneIsOpen() public {
        vm.expectRevert(CampaignFactory.RoundStillOpen.selector);
        factory.startRound(ROUND, CLAIM_PERIOD);
    }

    function test_RevertWhen_StartRoundWithInvalidPeriods() public {
        _endRound();
        vm.expectRevert(abi.encodeWithSelector(CampaignFactory.InvalidDuration.selector, 0));
        factory.startRound(0, CLAIM_PERIOD);
        vm.expectRevert(CampaignFactory.InvalidPeriod.selector);
        factory.startRound(ROUND, 0);
    }

    // ------------------------------------------------------------------ registration and sponsors

    function test_CampaignCreatedDuringRoundIsRegistered() public {
        Campaign c = _create(1 ether, _one());
        assertEq(address(c.round()), address(round));
        assertEq(c.getSummary().round, address(round));
        (bool registered,,,,) = round.projects(address(c));
        assertTrue(registered);
        assertEq(round.getProjects()[0], address(c));
    }

    function test_CampaignCreatedAfterRoundIsNotRegistered() public {
        _endRound();
        Campaign c = _create(1 ether, _one());
        assertEq(address(c.round()), address(0));
        assertEq(round.getProjects().length, 0);
        _donate(c, alice, 1 ether); // works without a round
        assertEq(c.raised(), 1 ether);
    }

    function test_CampaignCreatedBeforeAnyRoundIsNotRegistered() public {
        CampaignFactory fresh = new CampaignFactory(VOTING, TIMEOUT, new MockV3Aggregator(8, 3000e8), 1 hours);
        vm.prank(creator);
        Campaign c = Campaign(payable(fresh.createCampaign("T", "", "", 1 ether, 1 days, _one())));
        assertEq(address(c.round()), address(0));
    }

    function test_Fund() public {
        vm.expectEmit(true, false, false, true, address(round));
        emit MatchingRound.Funded(sponsor, 2 ether, 2 ether);
        _fund(2 ether);
        _fund(1 ether);
        assertEq(round.pool(), 3 ether);
        assertEq(address(round).balance, 3 ether);
    }

    function test_RevertWhen_FundWithZero() public {
        vm.expectRevert(MatchingRound.ZeroAmount.selector);
        _fund(0);
    }

    function test_RevertWhen_FundAfterRound() public {
        _endRound();
        vm.expectRevert(MatchingRound.RoundClosed.selector);
        _fund(1 ether);
    }

    function test_RevertWhen_RegisterNotFromFactory() public {
        vm.expectRevert(MatchingRound.NotFactory.selector);
        round.register(alice);
    }

    function test_RevertWhen_RegisterAfterRound() public {
        _endRound();
        vm.prank(address(factory));
        vm.expectRevert(MatchingRound.RoundClosed.selector);
        round.register(alice);
    }

    function test_RevertWhen_RecordContributionNotFromProject() public {
        vm.expectRevert(abi.encodeWithSelector(MatchingRound.NotProject.selector, address(this)));
        round.recordContribution(alice, 1 ether);
    }

    function test_RevertWhen_ReturnMatchingNotFromProject() public {
        vm.expectRevert(abi.encodeWithSelector(MatchingRound.NotProject.selector, address(this)));
        round.returnMatching();
    }

    // ------------------------------------------------------------------ the formula

    function test_QuadraticScore_SingleBackerScoresZero() public pure {
        assertEq(CrowdfundMath.quadraticScore(Math.sqrt(4 ether), 4 ether), 0);
        // floored roots can make (Σ√c)² slightly smaller than Σc: clamped to 0
        assertEq(CrowdfundMath.quadraticScore(Math.sqrt(2 ether), 2 ether), 0);
    }

    /// @dev Hand-computed, with amounts whose square roots are exact (in wei):
    ///      A: 16 backers × 0.25 ETH -> (16 × 5e8)² − 4e18 = 64e18 − 4e18 = 60e18
    ///      B:  4 backers × 1 ETH    -> (4 × 1e9)²  − 4e18 = 16e18 − 4e18 = 12e18
    ///      C:  1 backer  × 4 ETH    -> (2e9)²      − 4e18 = 0
    ///      All three raised 4 ETH; a 9 ETH pool splits 60:12:0 -> 7.5 / 1.5 / 0 ETH.
    function test_Formula_ManySmallBackersBeatFewLargeOnes() public {
        Campaign a = _create(1 ether, _one());
        Campaign b = _create(1 ether, _one());
        Campaign c = _create(1 ether, _one());
        _donateMany(a, "a", 16, 0.25 ether);
        _donateMany(b, "b", 4, 1 ether);
        _donate(c, alice, 4 ether);
        _fund(9 ether);

        (,,,, uint256 scoreA) = round.projects(address(a));
        (,,,, uint256 scoreB) = round.projects(address(b));
        (,,,, uint256 scoreC) = round.projects(address(c));
        assertEq(scoreA, 60e18);
        assertEq(scoreB, 12e18);
        assertEq(scoreC, 0);
        assertEq(round.totalScore(), 72e18);

        assertEq(round.matchingOf(address(a)), 7.5 ether);
        assertEq(round.matchingOf(address(b)), 1.5 ether);
        assertEq(round.matchingOf(address(c)), 0);
    }

    function test_Formula_RepeatDonationsCountPerBacker() public {
        Campaign c = _create(1 ether, _one());
        _donate(c, alice, 1 ether);
        _donate(c, alice, 3 ether); // alice: 4 ETH in total, √ = 2e9
        _donate(c, bob, 4 ether);
        assertEq(round.contributionOf(address(c), alice), 4 ether);
        (,, uint256 sumSqrt, uint256 sumContrib, uint256 score) = round.projects(address(c));
        assertEq(sumSqrt, 4e9);
        assertEq(sumContrib, 8 ether);
        assertEq(score, 16e18 - 8e18);
    }

    function test_Formula_NoMatchingWithoutScore() public {
        Campaign c = _create(1 ether, _one());
        _fund(1 ether);
        assertEq(round.matchingOf(address(c)), 0); // totalScore == 0
    }

    function test_ContributionAfterRoundDoesNotCount() public {
        Campaign c = _create(1 ether, _one());
        _donate(c, alice, 1 ether);
        _donate(c, bob, 1 ether);
        uint256 scoreBefore = round.totalScore();

        _endRound();
        _donate(c, makeAddr("late"), 1 ether);
        assertEq(c.raised(), 3 ether);
        assertEq(round.totalScore(), scoreBefore);
    }

    function test_EmitsContributionRecorded() public {
        Campaign c = _create(1 ether, _one());
        _donate(c, alice, 1 ether);
        vm.expectEmit(true, true, false, true, address(round));
        emit MatchingRound.ContributionRecorded(address(c), bob, 1 ether, 2e18); // (2e9)² − 2e18
        _donate(c, bob, 1 ether);
    }

    /// @dev The incremental update must give exactly what a full recomputation gives.
    function testFuzz_IncrementalEqualsFullRecomputation(uint96[8] memory amounts, uint8 pattern) public {
        Campaign[2] memory cs = [_create(1 ether, _one()), _create(1 ether, _one())];
        address[3] memory backers = [alice, bob, makeAddr("carol")];

        for (uint256 i = 0; i < amounts.length; i++) {
            uint256 amount = bound(amounts[i], 1, 1000 ether);
            _donate(cs[(pattern >> (i % 8)) & 1], backers[i % 3], amount);
        }

        uint256 total = 0;
        for (uint256 p = 0; p < 2; p++) {
            uint256 sumSqrt = 0;
            uint256 sumContrib = 0;
            for (uint256 b = 0; b < 3; b++) {
                uint256 given = round.contributionOf(address(cs[p]), backers[b]);
                sumSqrt += Math.sqrt(given);
                sumContrib += given;
            }
            uint256 expected = CrowdfundMath.quadraticScore(sumSqrt, sumContrib);
            (,, uint256 storedSqrt, uint256 storedContrib, uint256 score) = round.projects(address(cs[p]));
            assertEq(storedSqrt, sumSqrt);
            assertEq(storedContrib, sumContrib);
            assertEq(score, expected);
            total += expected;
        }
        assertEq(round.totalScore(), total);
    }

    function testFuzz_SharesNeverExceedPool(uint96 pool, uint96 a1, uint96 a2, uint96 b1) public {
        Campaign a = _create(1 ether, _one());
        Campaign b = _create(1 ether, _one());
        _donate(a, alice, bound(a1, 1, 100 ether));
        _donate(a, bob, bound(a2, 1, 100 ether));
        _donate(b, alice, bound(b1, 1, 100 ether));
        _donate(b, bob, bound(b1, 1, 100 ether));
        _fund(bound(pool, 1, 50 ether));
        assertLe(round.matchingOf(address(a)) + round.matchingOf(address(b)), round.pool());
    }

    // ------------------------------------------------------------------ estimateMatching

    function test_EstimateMatching_MatchesResultAfterDonating() public {
        Campaign a = _create(1 ether, _one());
        Campaign b = _create(1 ether, _one());
        _donate(a, alice, 1 ether);
        _donate(b, alice, 1 ether);
        _donate(b, bob, 1 ether);
        _fund(5 ether);

        uint256 estimate = round.estimateMatching(address(a), bob, 0.5 ether);
        assertGt(estimate, round.matchingOf(address(a)));
        _donate(a, bob, 0.5 ether);
        assertEq(round.matchingOf(address(a)), estimate);
    }

    function test_EstimateMatching_UnchangedWhenNotApplicable() public {
        Campaign a = _create(1 ether, _one());
        _donate(a, alice, 1 ether);
        _donate(a, bob, 1 ether);
        _fund(1 ether);
        uint256 current = round.matchingOf(address(a));

        assertEq(round.estimateMatching(address(a), bob, 0), current);
        assertEq(round.estimateMatching(alice, bob, 1 ether), 0); // not a project
        _endRound();
        assertEq(round.estimateMatching(address(a), bob, 1 ether), current);
    }

    function test_EstimateMatching_ZeroWhenNoScore() public {
        Campaign a = _create(1 ether, _one());
        _fund(1 ether);
        assertEq(round.estimateMatching(address(a), alice, 1 ether), 0); // one backer, score 0
    }

    // ------------------------------------------------------------------ claimMatching

    /// @dev A campaign with two 1 ETH backers (score 2e18) and a second one with a single backer.
    function _setupTwoProjects() internal returns (Campaign good, Campaign single) {
        good = _create(2 ether, _two());
        single = _create(1 ether, _one());
        _donate(good, alice, 1 ether);
        _donate(good, bob, 1 ether);
        _donate(single, alice, 1 ether);
        _fund(3 ether);
    }

    function test_ClaimMatching() public {
        (Campaign good,) = _setupTwoProjects();
        _endRound();

        vm.expectEmit(true, false, false, true, address(round));
        emit MatchingRound.MatchingClaimed(address(good), 3 ether);
        vm.expectEmit(false, false, false, true, address(good));
        emit Campaign.MatchingReceived(3 ether);
        vm.prank(makeAddr("anyone"));
        round.claimMatching(address(good));

        assertEq(good.matchingFunds(), 3 ether);
        assertEq(good.totalFunds(), 5 ether);
        assertEq(good.getSummary().matching, 3 ether);
        assertEq(address(good).balance, 5 ether);
        assertEq(address(round).balance, 0);
    }

    function test_RevertWhen_ClaimMatchingBeforeRoundEnds() public {
        (Campaign good,) = _setupTwoProjects();
        vm.expectRevert(MatchingRound.RoundNotEnded.selector);
        round.claimMatching(address(good));
    }

    function test_RevertWhen_ClaimMatchingForNonProject() public {
        _endRound();
        vm.expectRevert(abi.encodeWithSelector(MatchingRound.NotProject.selector, alice));
        round.claimMatching(alice);
    }

    function test_RevertWhen_ClaimMatchingAfterDeadline() public {
        (Campaign good,) = _setupTwoProjects();
        vm.warp(round.claimDeadline() + 1);
        vm.expectRevert(MatchingRound.ClaimPeriodOver.selector);
        round.claimMatching(address(good));
    }

    function test_RevertWhen_ClaimMatchingTwice() public {
        (Campaign good,) = _setupTwoProjects();
        _endRound();
        round.claimMatching(address(good));
        vm.expectRevert(MatchingRound.AlreadyClaimed.selector);
        round.claimMatching(address(good));
    }

    function test_RevertWhen_ClaimMatchingWithGoalNotReached() public {
        Campaign c = _create(10 ether, _one());
        _donate(c, alice, 1 ether);
        _donate(c, bob, 1 ether);
        _fund(1 ether);
        _endRound();
        vm.expectRevert(MatchingRound.NotEligible.selector);
        round.claimMatching(address(c));
    }

    function test_RevertWhen_ClaimMatchingWithZeroShare() public {
        (, Campaign single) = _setupTwoProjects();
        _endRound();
        vm.expectRevert(MatchingRound.NothingToClaim.selector);
        round.claimMatching(address(single));
    }

    function test_RevertWhen_ClaimMatchingForCancelledCampaign() public {
        (Campaign good,) = _setupTwoProjects();
        vm.prank(creator);
        good.claimMilestone();
        vm.prank(creator);
        good.requestMilestoneVote("ipfs://proof");
        vm.prank(alice);
        good.vote(false);
        vm.warp(block.timestamp + VOTING); // vote rejected, round over, claim period still running
        assertEq(uint256(good.state()), uint256(Campaign.State.Cancelled));
        vm.expectRevert(MatchingRound.NotEligible.selector);
        round.claimMatching(address(good));
    }

    function test_RevertWhen_ReceiveMatchingNotFromRound() public {
        (Campaign good,) = _setupTwoProjects();
        vm.expectRevert(Campaign.NotRound.selector);
        good.receiveMatching{value: 1 ether}();
    }

    // ------------------------------------------------------------------ matching and tranches

    function test_MatchingAfterAdvanceFlowsIntoLaterTranches() public {
        (Campaign good,) = _setupTwoProjects();
        vm.prank(creator);
        good.claimMilestone(); // advance: 30% of 2 ETH
        assertEq(good.released(), 0.6 ether);

        _endRound();
        round.claimMatching(address(good)); // +3 ETH -> total 5 ETH

        vm.prank(creator);
        good.requestMilestoneVote("ipfs://proof");
        vm.warp(block.timestamp + VOTING);
        uint256 before = creator.balance;
        vm.prank(creator);
        good.claimMilestone(); // the rest: 5 − 0.6
        assertEq(creator.balance - before, 4.4 ether);
        assertEq(good.released(), 5 ether);
        assertEq(address(good).balance, 0);
        assertEq(uint256(good.state()), uint256(Campaign.State.Completed));
    }

    function test_MatchingForCompletedCampaignGoesToCreator() public {
        Campaign c = _create(1 ether, _one());
        _donate(c, alice, 1 ether);
        _donate(c, bob, 1 ether);
        _fund(2 ether);
        vm.prank(creator);
        c.claimMilestone(); // single milestone: everything, Completed

        _endRound();
        uint256 before = creator.balance;
        round.claimMatching(address(c));
        assertEq(creator.balance - before, 2 ether);
        assertEq(c.released(), c.totalFunds());
        assertEq(address(c).balance, 0);
    }

    // ------------------------------------------------------------------ cancellation

    /// @dev Matching claimed during funding, advance taken, then the vote rejects milestone 2.
    function _cancelledWithMatching() internal returns (Campaign good) {
        (good,) = _setupTwoProjects();
        _endRound(); // still within the campaign's funding period
        round.claimMatching(address(good)); // total 5 ETH
        vm.prank(creator);
        good.claimMilestone(); // 30% of 5 = 1.5 ETH
        vm.prank(creator);
        good.requestMilestoneVote("ipfs://proof");
        vm.prank(alice);
        good.vote(false);
        vm.warp(block.timestamp + VOTING);
        assertEq(uint256(good.state()), uint256(Campaign.State.Cancelled));
    }

    function test_ReturnMatchingAfterCancellation() public {
        Campaign good = _cancelledWithMatching();
        // 3.5 ETH left: 3/5 of it is matching (2.1 ETH), 2/5 belongs to the backers (0.7 ETH each)
        vm.expectEmit(false, false, false, true, address(good));
        emit Campaign.MatchingReturned(2.1 ether);
        vm.expectEmit(true, false, false, true, address(round));
        emit MatchingRound.MatchingReturned(address(good), 2.1 ether);
        vm.prank(makeAddr("anyone"));
        good.returnMatching();
        assertTrue(good.matchingReturned());
        assertEq(address(round).balance, 2.1 ether);

        assertEq(good.refundableOf(alice), 0.7 ether);
        vm.prank(alice);
        good.refund();
        vm.prank(bob);
        good.refund();
        assertEq(address(good).balance, 0);
    }

    function test_RevertWhen_ReturnMatchingTwice() public {
        Campaign good = _cancelledWithMatching();
        good.returnMatching();
        vm.expectRevert(Campaign.NothingToReturn.selector);
        good.returnMatching();
    }

    function test_RevertWhen_ReturnMatchingWithoutMatching() public {
        Campaign c = _create(1 ether, _one());
        _donate(c, alice, 1 ether);
        vm.warp(c.deadline() + TIMEOUT); // advance never claimed -> Cancelled
        vm.expectRevert(Campaign.NothingToReturn.selector);
        c.returnMatching();
    }

    function test_RevertWhen_ReturnMatchingNotCancelled() public {
        (Campaign good,) = _setupTwoProjects();
        vm.expectRevert(
            abi.encodeWithSelector(Campaign.WrongState.selector, Campaign.State.Cancelled, Campaign.State.Funding)
        );
        good.returnMatching();
    }

    // ------------------------------------------------------------------ leftover

    function test_ReclaimLeftover() public {
        (Campaign good,) = _setupTwoProjects(); // the single-backer campaign scores 0
        Campaign failing = _create(50 ether, _one());
        _donate(failing, alice, 1 ether);
        _donate(failing, bob, 1 ether); // score 2e18, but its goal is never reached
        _endRound();
        round.claimMatching(address(good)); // half of the 3 ETH pool
        assertEq(good.matchingFunds(), 1.5 ether);

        vm.warp(round.claimDeadline() + 1);
        uint256 before = address(this).balance;
        vm.expectEmit(true, false, false, true, address(round));
        emit MatchingRound.LeftoverReclaimed(address(this), 1.5 ether);
        round.reclaimLeftover();
        assertEq(address(this).balance - before, 1.5 ether);
        assertEq(address(round).balance, 0);
    }

    function test_RevertWhen_ReclaimLeftoverTooEarly() public {
        _setupTwoProjects();
        vm.warp(round.claimDeadline());
        vm.expectRevert(MatchingRound.ClaimPeriodNotOver.selector);
        round.reclaimLeftover();
    }

    function test_RevertWhen_ReclaimLeftoverByNonOwner() public {
        vm.warp(round.claimDeadline() + 1);
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(Ownable.OwnableUnauthorizedAccount.selector, alice));
        round.reclaimLeftover();
    }

    function test_RevertWhen_ReclaimLeftoverWithNothingLeft() public {
        vm.warp(round.claimDeadline() + 1);
        vm.expectRevert(MatchingRound.NothingToClaim.selector);
        round.reclaimLeftover();
    }

    function test_RevertWhen_ReclaimLeftoverTransferFails() public {
        _fund(1 ether);
        round.transferOwnership(address(new RejectEtherOwner()));
        vm.warp(round.claimDeadline() + 1);
        vm.prank(round.owner());
        vm.expectRevert(MatchingRound.TransferFailed.selector);
        round.reclaimLeftover();
    }
}

/// @dev An owner contract that cannot receive ETH.
contract RejectEtherOwner {}

// SPDX-License-Identifier: MIT
pragma solidity ^0.8.31;

import {Test} from "forge-std/Test.sol";
import {ReentrancyGuard} from "@openzeppelin/contracts/utils/ReentrancyGuard.sol";
import {Math} from "@openzeppelin/contracts/utils/math/Math.sol";
import {Campaign} from "../src/Campaign.sol";
import {CampaignFactory} from "../src/CampaignFactory.sol";
import {SupporterNFT} from "../src/SupporterNFT.sol";
import {CrowdfundMath} from "../src/libraries/CrowdfundMath.sol";
import {MockV3Aggregator} from "../src/mocks/MockV3Aggregator.sol";

/// @dev Contributes, then, when it receives the refund, tries to claim again from `receive`.
contract RefundAttacker {
    Campaign public immutable campaign;
    bool public reentered;
    bytes public reentryError;

    constructor(Campaign campaign_) {
        campaign = campaign_;
    }

    function donate() external payable {
        campaign.contribute{value: msg.value}();
    }

    function attack() external {
        campaign.refund();
    }

    receive() external payable {
        if (reentered) return;
        reentered = true;
        try campaign.refund() {} catch (bytes memory reason) {
            reentryError = reason;
        }
    }
}

/// @dev A creator contract that, when it receives a tranche, tries to claim the next one from `receive`.
contract ClaimAttacker {
    Campaign public campaign;
    bool public reentered;
    bytes public reentryError;

    function create(CampaignFactory factory, Campaign.MilestoneInput[] memory milestones) external {
        campaign = Campaign(payable(factory.createCampaign("T", "", "", 1 ether, 1 days, milestones)));
    }

    function claim() external {
        campaign.claimMilestone();
    }

    receive() external payable {
        if (reentered) return;
        reentered = true;
        try campaign.claimMilestone() {} catch (bytes memory reason) {
            reentryError = reason;
        }
    }
}

/// @dev Contract without `receive`: any ETH sent to it fails.
contract RejectEther {}

contract CampaignTest is Test {
    CampaignFactory internal factory;
    SupporterNFT internal nft;
    Campaign internal campaign;

    address internal creator = makeAddr("creator");
    address internal alice = makeAddr("alice");
    address internal bob = makeAddr("bob");
    address internal carol = makeAddr("carol");

    uint256 internal constant GOAL = 10 ether;
    uint256 internal constant DURATION = 7 days;
    uint256 internal constant VOTING = 2 days;
    uint256 internal constant TIMEOUT = 10 days;
    string internal constant PROOF = "ipfs://proof";
    uint256 internal deadline;

    function setUp() public {
        factory = new CampaignFactory(VOTING, TIMEOUT, new MockV3Aggregator(8, 3000e8), 1 hours);
        nft = factory.nft();
        campaign = _create(creator, GOAL, _threeMilestones());
        deadline = block.timestamp + DURATION;

        vm.deal(alice, 100 ether);
        vm.deal(bob, 100 ether);
        vm.deal(carol, 100 ether);
    }

    // ------------------------------------------------------------------ helpers

    /// @dev 30% advance, 50%, 20%.
    function _threeMilestones() internal pure returns (Campaign.MilestoneInput[] memory list) {
        list = new Campaign.MilestoneInput[](3);
        list[0] = Campaign.MilestoneInput("Advance", 3000);
        list[1] = Campaign.MilestoneInput("Build", 5000);
        list[2] = Campaign.MilestoneInput("Launch", 2000);
    }

    function _oneMilestone() internal pure returns (Campaign.MilestoneInput[] memory list) {
        list = new Campaign.MilestoneInput[](1);
        list[0] = Campaign.MilestoneInput("Everything", 10_000);
    }

    function _create(address who, uint256 goal, Campaign.MilestoneInput[] memory milestones)
        internal
        returns (Campaign)
    {
        vm.prank(who);
        return Campaign(payable(factory.createCampaign("Titlu", "Descriere", "ipfs://cid", goal, DURATION, milestones)));
    }

    function _contribute(address backer, uint256 amount) internal {
        vm.prank(backer);
        campaign.contribute{value: amount}();
    }

    /// @dev Alice 6 ETH, Bob 4 ETH: the goal is met exactly.
    function _reachGoal() internal {
        _contribute(alice, 6 ether);
        _contribute(bob, 4 ether);
    }

    function _claim() internal {
        vm.prank(creator);
        campaign.claimMilestone();
    }

    function _requestVote() internal {
        vm.prank(creator);
        campaign.requestMilestoneVote(PROOF);
    }

    function _vote(address backer, bool approve) internal {
        vm.prank(backer);
        campaign.vote(approve);
    }

    function _voteEnd() internal view returns (uint256) {
        return campaign.getMilestones()[campaign.claimedCount()].voteEnd;
    }

    /// @dev Goal met, advance claimed, vote on milestone 2 open.
    function _toOpenVote() internal {
        _reachGoal();
        _claim();
        _requestVote();
    }

    /// @dev Alice (6 ETH) rejects milestone 2 and the vote ends: the campaign is cancelled.
    function _toCancelledByVote() internal {
        _toOpenVote();
        _vote(alice, false);
        vm.warp(_voteEnd());
    }

    function _wrongState(Campaign.State expected, Campaign.State actual) internal pure returns (bytes memory) {
        return abi.encodeWithSelector(Campaign.WrongState.selector, expected, actual);
    }

    function _notRefundable(Campaign.State actual) internal pure returns (bytes memory) {
        return abi.encodeWithSelector(Campaign.NotRefundable.selector, actual);
    }

    function _assertState(Campaign.State expected) internal view {
        assertEq(uint8(campaign.state()), uint8(expected));
    }

    // ------------------------------------------------------------------ contribute

    function test_Contribute_UpdatesRaisedContributionsAndBackers() public {
        _contribute(alice, 1 ether);
        _contribute(alice, 2 ether);
        _contribute(bob, 3 ether);

        assertEq(campaign.raised(), 6 ether);
        assertEq(campaign.contributions(alice), 3 ether);
        assertEq(campaign.contributions(bob), 3 ether);
        assertEq(campaign.backersCount(), 2);
        assertEq(address(campaign).balance, 6 ether);
    }

    function test_Contribute_EmitsContributed() public {
        _contribute(alice, 1 ether);

        vm.expectEmit(true, false, false, true, address(campaign));
        emit Campaign.Contributed(alice, 2 ether, 3 ether);
        _contribute(alice, 2 ether);
    }

    function test_Contribute_MintsNftOnlyOnFirstContribution() public {
        _contribute(alice, 1 ether);
        assertEq(nft.balanceOf(alice), 1);
        assertEq(nft.ownerOf(1), alice);
        assertEq(nft.campaignOf(1), address(campaign));

        _contribute(alice, 1 ether);
        assertEq(nft.balanceOf(alice), 1);

        _contribute(bob, 1 ether);
        assertEq(nft.ownerOf(2), bob);
    }

    function test_Contribute_AllowedAboveGoalBeforeDeadline() public {
        _reachGoal();
        _contribute(alice, 1 ether);

        assertEq(campaign.raised(), GOAL + 1 ether);
        assertEq(campaign.progressPercent(), 110);
    }

    function test_RevertWhen_ContributeZero() public {
        vm.expectRevert(Campaign.ZeroAmount.selector);
        _contribute(alice, 0);
    }

    function test_RevertWhen_ContributeAfterDeadline() public {
        vm.warp(deadline);
        vm.expectRevert(_wrongState(Campaign.State.Funding, Campaign.State.Failed));
        _contribute(alice, 1 ether);
    }

    function test_RevertWhen_ContributeAfterFirstClaim() public {
        _reachGoal();
        _claim();

        vm.expectRevert(_wrongState(Campaign.State.Funding, Campaign.State.InProgress));
        _contribute(alice, 1 ether);
    }

    // ------------------------------------------------------------------ receive

    function test_Receive_CountsAsContribution() public {
        vm.prank(alice);
        (bool ok,) = address(campaign).call{value: 2 ether}("");

        assertTrue(ok);
        assertEq(campaign.raised(), 2 ether);
        assertEq(campaign.contributions(alice), 2 ether);
        assertEq(campaign.backersCount(), 1);
        assertEq(nft.balanceOf(alice), 1);
    }

    function test_RevertWhen_ReceiveAfterDeadline() public {
        vm.warp(deadline);
        vm.prank(alice);
        (bool ok, bytes memory err) = address(campaign).call{value: 1 ether}("");

        assertFalse(ok);
        assertEq(err, _wrongState(Campaign.State.Funding, Campaign.State.Failed));
    }

    // ------------------------------------------------------------------ first tranche (advance)

    function test_RevertWhen_ClaimByNonCreator() public {
        _reachGoal();
        vm.prank(alice);
        vm.expectRevert(Campaign.NotCreator.selector);
        campaign.claimMilestone();
    }

    function test_RevertWhen_ClaimBeforeGoal() public {
        _contribute(alice, GOAL - 1);
        vm.prank(creator);
        vm.expectRevert(Campaign.GoalNotReached.selector);
        campaign.claimMilestone();
    }

    function test_ClaimFirstTranche_PaysItsShareOfEverythingRaised() public {
        _reachGoal();
        _contribute(carol, 1 ether);

        vm.expectEmit(true, false, false, true, address(campaign));
        emit Campaign.MilestoneReleased(0, 3.3 ether);
        _claim();

        assertEq(creator.balance, 3.3 ether);
        assertEq(address(campaign).balance, 7.7 ether);
        assertEq(campaign.claimedCount(), 1);
        assertEq(campaign.released(), 3.3 ether);
        assertEq(campaign.lastClaimAt(), block.timestamp);
        _assertState(Campaign.State.InProgress);
    }

    function test_ClaimFirstTranche_AfterDeadline() public {
        _reachGoal();
        vm.warp(deadline + 1 days);
        _claim();
        assertEq(creator.balance, 3 ether);
    }

    function test_RevertWhen_ClaimFirstTrancheAfterTimeout() public {
        _reachGoal();
        vm.warp(deadline + TIMEOUT);
        vm.prank(creator);
        vm.expectRevert(_wrongState(Campaign.State.InProgress, Campaign.State.Cancelled));
        campaign.claimMilestone();
    }

    function test_RevertWhen_ClaimToCreatorThatRejectsEther() public {
        address rejecter = address(new RejectEther());
        Campaign c = _create(rejecter, 1 ether, _oneMilestone());
        vm.prank(alice);
        c.contribute{value: 1 ether}();

        vm.prank(rejecter);
        vm.expectRevert(Campaign.TransferFailed.selector);
        c.claimMilestone();
    }

    // ------------------------------------------------------------------ requestMilestoneVote

    function test_RevertWhen_RequestVoteByNonCreator() public {
        _reachGoal();
        _claim();
        vm.prank(alice);
        vm.expectRevert(Campaign.NotCreator.selector);
        campaign.requestMilestoneVote(PROOF);
    }

    function test_RevertWhen_RequestVoteWhileFunding() public {
        vm.prank(creator);
        vm.expectRevert(_wrongState(Campaign.State.InProgress, Campaign.State.Funding));
        campaign.requestMilestoneVote(PROOF);
    }

    function test_RevertWhen_RequestVoteBeforeFirstClaim() public {
        _reachGoal();
        vm.warp(deadline);
        vm.prank(creator);
        vm.expectRevert(Campaign.PreviousMilestoneNotClaimed.selector);
        campaign.requestMilestoneVote(PROOF);
    }

    function test_RevertWhen_RequestVoteWithEmptyProof() public {
        _reachGoal();
        _claim();
        vm.prank(creator);
        vm.expectRevert(Campaign.EmptyProof.selector);
        campaign.requestMilestoneVote("");
    }

    function test_RevertWhen_RequestVoteTwice() public {
        _toOpenVote();
        vm.prank(creator);
        vm.expectRevert(Campaign.VoteAlreadyRequested.selector);
        campaign.requestMilestoneVote(PROOF);
    }

    function test_RequestVote_OpensVote() public {
        _reachGoal();
        _claim();

        vm.expectEmit(true, false, false, true, address(campaign));
        emit Campaign.MilestoneVoteRequested(1, PROOF, block.timestamp + VOTING);
        _requestVote();

        Campaign.Milestone memory m = campaign.getMilestones()[1];
        assertEq(m.proofURI, PROOF);
        assertEq(m.voteEnd, block.timestamp + VOTING);
        assertEq(campaign.nextDeadline(), block.timestamp + VOTING);
    }

    // ------------------------------------------------------------------ vote

    function test_RevertWhen_VoteWithoutOpenVote() public {
        _reachGoal();
        vm.prank(alice);
        vm.expectRevert(Campaign.NoVoteOpen.selector);
        campaign.vote(true);

        _claim();
        vm.prank(alice);
        vm.expectRevert(Campaign.NoVoteOpen.selector);
        campaign.vote(true);
    }

    function test_RevertWhen_VoteAfterVoteEnd() public {
        _toOpenVote();
        vm.warp(_voteEnd());
        vm.prank(alice);
        vm.expectRevert(Campaign.NoVoteOpen.selector);
        campaign.vote(true);
    }

    function test_RevertWhen_VoteByNonBacker() public {
        _toOpenVote();
        vm.prank(carol);
        vm.expectRevert(Campaign.NotBacker.selector);
        campaign.vote(true);
    }

    function test_RevertWhen_VoteTwice() public {
        _toOpenVote();
        _vote(alice, true);
        vm.prank(alice);
        vm.expectRevert(Campaign.AlreadyVoted.selector);
        campaign.vote(false);
    }

    function test_Vote_IsWeightedByContribution() public {
        _toOpenVote();

        vm.expectEmit(true, true, false, true, address(campaign));
        emit Campaign.Voted(alice, 1, true, 6 ether);
        _vote(alice, true);
        _vote(bob, false);

        Campaign.Milestone memory m = campaign.getMilestones()[1];
        assertEq(m.yesWeight, 6 ether);
        assertEq(m.noWeight, 4 ether);
        assertTrue(campaign.hasVoted(1, alice));
        assertTrue(campaign.hasVoted(1, bob));
        assertFalse(campaign.hasVoted(1, carol));
    }

    function test_RevertWhen_VoteAfterCompleted() public {
        Campaign c = _create(creator, 1 ether, _oneMilestone());
        vm.prank(alice);
        c.contribute{value: 1 ether}();
        vm.prank(creator);
        c.claimMilestone();

        vm.prank(alice);
        vm.expectRevert(Campaign.NoVoteOpen.selector);
        c.vote(true);
    }

    // ------------------------------------------------------------------ later tranches

    function test_RevertWhen_ClaimNextBeforeVoteRequested() public {
        _reachGoal();
        _claim();
        vm.prank(creator);
        vm.expectRevert(Campaign.VoteNotRequested.selector);
        campaign.claimMilestone();
    }

    function test_RevertWhen_ClaimNextWhileVoteOpen() public {
        _toOpenVote();
        vm.prank(creator);
        vm.expectRevert(Campaign.VoteStillOpen.selector);
        campaign.claimMilestone();
    }

    function test_ClaimNext_AfterApproval() public {
        _toOpenVote();
        _vote(alice, true);
        _vote(bob, false);
        vm.warp(_voteEnd());

        vm.expectEmit(true, false, false, true, address(campaign));
        emit Campaign.MilestoneReleased(1, 5 ether);
        _claim();

        assertEq(creator.balance, 8 ether);
        assertEq(campaign.released(), 8 ether);
        assertEq(campaign.getMilestones()[1].released, 5 ether);
    }

    function test_ClaimNext_ApprovedWhenNobodyVotes() public {
        _toOpenVote();
        vm.warp(_voteEnd());
        _assertState(Campaign.State.InProgress);
        _claim();
        assertEq(campaign.claimedCount(), 2);
    }

    function test_ClaimNext_ApprovedOnTie() public {
        _contribute(alice, 5 ether);
        _contribute(bob, 5 ether);
        _claim();
        _requestVote();
        _vote(alice, true);
        _vote(bob, false);
        vm.warp(_voteEnd());

        _assertState(Campaign.State.InProgress);
        _claim();
        assertEq(campaign.claimedCount(), 2);
    }

    function test_RevertWhen_ClaimNextAfterRejection() public {
        _toCancelledByVote();
        _assertState(Campaign.State.Cancelled);

        vm.prank(creator);
        vm.expectRevert(_wrongState(Campaign.State.InProgress, Campaign.State.Cancelled));
        campaign.claimMilestone();
    }

    function test_Claim_AllTranchesAddUpToTotal() public {
        _contribute(alice, GOAL + 7);
        _claim();
        for (uint256 i = 1; i < 3; i++) {
            _requestVote();
            vm.warp(_voteEnd());
            _claim();
        }

        assertEq(creator.balance, GOAL + 7);
        assertEq(address(campaign).balance, 0);
        _assertState(Campaign.State.Completed);

        vm.prank(creator);
        vm.expectRevert(_wrongState(Campaign.State.InProgress, Campaign.State.Completed));
        campaign.claimMilestone();
    }

    function test_SingleMilestone_PaysEverythingAtOnce() public {
        Campaign c = _create(creator, 1 ether, _oneMilestone());
        vm.prank(alice);
        c.contribute{value: 1.5 ether}();

        vm.prank(creator);
        c.claimMilestone();

        assertEq(creator.balance, 1.5 ether);
        assertEq(uint8(c.state()), uint8(Campaign.State.Completed));
        assertEq(c.nextDeadline(), 0);
    }

    // ------------------------------------------------------------------ timeouts

    function test_State_CancelledWhenFirstTrancheNotClaimedInTime() public {
        _reachGoal();
        vm.warp(deadline + TIMEOUT - 1);
        _assertState(Campaign.State.InProgress);
        vm.warp(deadline + TIMEOUT);
        _assertState(Campaign.State.Cancelled);
    }

    function test_State_CancelledWhenVoteNotRequestedInTime() public {
        _reachGoal();
        _claim();
        vm.warp(block.timestamp + TIMEOUT);
        _assertState(Campaign.State.Cancelled);

        vm.prank(creator);
        vm.expectRevert(_wrongState(Campaign.State.InProgress, Campaign.State.Cancelled));
        campaign.requestMilestoneVote(PROOF);
    }

    function test_State_CancelledWhenApprovedTrancheNotClaimedInTime() public {
        _toOpenVote();
        uint256 voteEnd = _voteEnd();
        vm.warp(voteEnd + TIMEOUT - 1);
        _assertState(Campaign.State.InProgress);
        vm.warp(voteEnd + TIMEOUT);
        _assertState(Campaign.State.Cancelled);
    }

    // ------------------------------------------------------------------ refund

    function test_RevertWhen_RefundWhileFunding() public {
        _contribute(alice, 1 ether);
        vm.prank(alice);
        vm.expectRevert(_notRefundable(Campaign.State.Funding));
        campaign.refund();
    }

    function test_RevertWhen_RefundWhileInProgress() public {
        _toOpenVote();
        vm.prank(alice);
        vm.expectRevert(_notRefundable(Campaign.State.InProgress));
        campaign.refund();
    }

    function test_RevertWhen_RefundAfterCompleted() public {
        Campaign c = _create(creator, 1 ether, _oneMilestone());
        vm.prank(alice);
        c.contribute{value: 1 ether}();
        vm.prank(creator);
        c.claimMilestone();

        vm.prank(alice);
        vm.expectRevert(_notRefundable(Campaign.State.Completed));
        c.refund();
    }

    function test_Refund_FailedReturnsExactAmount() public {
        _contribute(alice, 1 ether);
        _contribute(alice, 0.5 ether);
        _contribute(bob, 2 ether);
        vm.warp(deadline);
        uint256 balanceBefore = alice.balance;
        assertEq(campaign.refundableOf(alice), 1.5 ether);

        vm.expectEmit(true, false, false, true, address(campaign));
        emit Campaign.Refunded(alice, 1.5 ether);
        vm.prank(alice);
        campaign.refund();

        assertEq(alice.balance, balanceBefore + 1.5 ether);
        assertEq(campaign.contributions(alice), 0);
        assertEq(address(campaign).balance, 2 ether);
    }

    function test_RevertWhen_RefundTwice() public {
        _contribute(alice, 1 ether);
        vm.warp(deadline);
        vm.startPrank(alice);
        campaign.refund();

        vm.expectRevert(Campaign.NothingToRefund.selector);
        campaign.refund();
        vm.stopPrank();
    }

    function test_RevertWhen_RefundByNonBacker() public {
        _contribute(alice, 1 ether);
        vm.warp(deadline);
        vm.prank(bob);
        vm.expectRevert(Campaign.NothingToRefund.selector);
        campaign.refund();
    }

    function test_Refund_CancelledReturnsProportionalShare() public {
        _toCancelledByVote();
        // 10 ETH raised, 3 ETH advance released: 7 ETH left, split 60/40.
        assertEq(campaign.refundableOf(alice), 4.2 ether);
        assertEq(campaign.refundableOf(bob), 2.8 ether);
        uint256 aliceBefore = alice.balance;
        uint256 bobBefore = bob.balance;

        vm.expectEmit(true, false, false, true, address(campaign));
        emit Campaign.Refunded(alice, 4.2 ether);
        vm.prank(alice);
        campaign.refund();
        vm.prank(bob);
        campaign.refund();

        assertEq(alice.balance, aliceBefore + 4.2 ether);
        assertEq(bob.balance, bobBefore + 2.8 ether);
        assertEq(address(campaign).balance, 0);
        assertEq(campaign.refundableOf(alice), 0);
    }

    function test_Refund_CancelledBeforeFirstClaimReturnsEverything() public {
        _reachGoal();
        vm.warp(deadline + TIMEOUT);
        uint256 before = alice.balance;

        vm.prank(alice);
        campaign.refund();

        assertEq(alice.balance, before + 6 ether);
    }

    function test_RevertWhen_RefundCancelledTwice() public {
        _toCancelledByVote();
        vm.startPrank(alice);
        campaign.refund();
        vm.expectRevert(Campaign.NothingToRefund.selector);
        campaign.refund();
        vm.stopPrank();
    }

    function test_RefundableOf_ZeroWhileNotRefundable() public {
        _contribute(alice, 1 ether);
        assertEq(campaign.refundableOf(alice), 0);
    }

    // ------------------------------------------------------------------ reentrancy

    function test_Refund_BlocksReentrancy() public {
        RefundAttacker attacker = new RefundAttacker(campaign);
        attacker.donate{value: 1 ether}();
        _contribute(bob, 2 ether);
        vm.warp(deadline);

        attacker.attack();

        assertTrue(attacker.reentered());
        assertEq(bytes4(attacker.reentryError()), ReentrancyGuard.ReentrancyGuardReentrantCall.selector);
        assertEq(address(attacker).balance, 1 ether);
        assertEq(address(campaign).balance, 2 ether);
    }

    function test_ClaimMilestone_BlocksReentrancy() public {
        Campaign.MilestoneInput[] memory halves = new Campaign.MilestoneInput[](2);
        halves[0] = Campaign.MilestoneInput("First", 5000);
        halves[1] = Campaign.MilestoneInput("Second", 5000);
        ClaimAttacker attacker = new ClaimAttacker();
        attacker.create(factory, halves);
        Campaign c = attacker.campaign();
        vm.prank(alice);
        c.contribute{value: 1 ether}();

        attacker.claim();

        assertTrue(attacker.reentered());
        assertEq(bytes4(attacker.reentryError()), ReentrancyGuard.ReentrancyGuardReentrantCall.selector);
        assertEq(address(attacker).balance, 0.5 ether);
        assertEq(c.claimedCount(), 1);
    }

    // ------------------------------------------------------------------ state and views

    function test_State_FundingBeforeDeadlineEvenWithGoalReached() public {
        _assertState(Campaign.State.Funding);
        _reachGoal();
        _assertState(Campaign.State.Funding);
        vm.warp(deadline - 1);
        _assertState(Campaign.State.Funding);
    }

    function test_State_FailedAfterDeadlineWithoutGoal() public {
        _contribute(alice, GOAL - 1);
        vm.warp(deadline);
        _assertState(Campaign.State.Failed);
    }

    function test_State_InProgressAfterDeadlineWithGoal() public {
        _reachGoal();
        vm.warp(deadline);
        _assertState(Campaign.State.InProgress);
    }

    function test_NextDeadline_FollowsTheFlow() public {
        assertEq(campaign.nextDeadline(), deadline);

        _reachGoal();
        vm.warp(deadline);
        assertEq(campaign.nextDeadline(), deadline + TIMEOUT);

        _claim();
        assertEq(campaign.nextDeadline(), block.timestamp + TIMEOUT);

        _requestVote();
        uint256 voteEnd = _voteEnd();
        assertEq(campaign.nextDeadline(), voteEnd);

        vm.warp(voteEnd);
        assertEq(campaign.nextDeadline(), voteEnd + TIMEOUT);
    }

    function test_NextDeadline_ZeroWhenFailed() public {
        vm.warp(deadline);
        assertEq(campaign.nextDeadline(), 0);
    }

    function test_GetMilestones() public {
        _reachGoal();
        _claim();

        Campaign.Milestone[] memory list = campaign.getMilestones();
        assertEq(list.length, 3);
        assertEq(campaign.milestoneCount(), 3);
        assertEq(list[0].title, "Advance");
        assertEq(list[0].bps, 3000);
        assertEq(list[0].released, 3 ether);
        assertEq(list[1].title, "Build");
        assertEq(list[1].bps, 5000);
        assertEq(list[1].voteEnd, 0);
        assertEq(list[2].title, "Launch");
        assertEq(list[2].released, 0);
    }

    function test_GetSummary() public {
        _contribute(alice, 1 ether);
        Campaign.Summary memory s = campaign.getSummary();

        assertEq(s.creator, creator);
        assertEq(s.title, "Titlu");
        assertEq(s.description, "Descriere");
        assertEq(s.imageURI, "ipfs://cid");
        assertEq(s.goal, GOAL);
        assertEq(s.goalUsd, 0);
        assertEq(s.raised, 1 ether);
        assertEq(s.deadline, deadline);
        assertEq(s.backersCount, 1);
        assertEq(s.milestoneCount, 3);
        assertEq(s.claimedCount, 0);
        assertEq(s.released, 0);
        assertEq(s.nextDeadline, deadline);
        assertEq(uint8(s.state), uint8(Campaign.State.Funding));
    }

    function test_ProgressPercent() public {
        assertEq(campaign.progressPercent(), 0);
        _contribute(alice, 2.5 ether);
        assertEq(campaign.progressPercent(), 25);
    }

    function test_TimeLeft() public {
        assertEq(campaign.timeLeft(), DURATION);
        vm.warp(block.timestamp + 1 days);
        assertEq(campaign.timeLeft(), DURATION - 1 days);
        vm.warp(deadline + 1);
        assertEq(campaign.timeLeft(), 0);
    }

    function test_CrowdfundMath() public pure {
        assertEq(CrowdfundMath.percent(1, 0), 0);
        assertEq(CrowdfundMath.percent(1, 3), 33);
        assertEq(CrowdfundMath.percent(30, 20), 150);
        assertEq(CrowdfundMath.timeLeft(100, 40), 60);
        assertEq(CrowdfundMath.timeLeft(100, 100), 0);
        assertEq(CrowdfundMath.timeLeft(100, 150), 0);
        assertEq(CrowdfundMath.share(10 ether, 3000), 3 ether);
        assertEq(CrowdfundMath.share(7, 5000), 3);
    }

    // ------------------------------------------------------------------ fuzz

    function testFuzz_Contribute(uint96 amount) public {
        amount = uint96(bound(amount, 1, type(uint96).max));
        vm.deal(alice, amount);

        _contribute(alice, amount);

        assertEq(campaign.raised(), amount);
        assertEq(campaign.contributions(alice), amount);
        assertEq(address(campaign).balance, amount);
        assertEq(campaign.progressPercent(), uint256(amount) * 100 / GOAL);
    }

    function testFuzz_RefundReturnsEachContribution(uint96 a, uint96 b) public {
        a = uint96(bound(a, 1, GOAL / 2));
        b = uint96(bound(b, 1, GOAL / 2 - 1));
        _contribute(alice, a);
        _contribute(bob, b);
        vm.warp(deadline);
        uint256 aliceBefore = alice.balance;
        uint256 bobBefore = bob.balance;

        vm.prank(alice);
        campaign.refund();
        vm.prank(bob);
        campaign.refund();

        assertEq(alice.balance, aliceBefore + a);
        assertEq(bob.balance, bobBefore + b);
        assertEq(address(campaign).balance, 0);
    }

    function testFuzz_TranchesAddUpToTotal(uint16 aBps, uint16 bBps, uint96 amount) public {
        aBps = uint16(bound(aBps, 1, 9998));
        bBps = uint16(bound(bBps, 1, 9999 - aBps));
        amount = uint96(bound(amount, 1 ether, type(uint96).max));
        Campaign.MilestoneInput[] memory list = new Campaign.MilestoneInput[](3);
        list[0] = Campaign.MilestoneInput("A", aBps);
        list[1] = Campaign.MilestoneInput("B", bBps);
        list[2] = Campaign.MilestoneInput("C", 10_000 - aBps - bBps);
        campaign = _create(creator, 1 ether, list);
        vm.deal(alice, amount);
        _contribute(alice, amount);

        _claim();
        assertEq(creator.balance, CrowdfundMath.share(amount, aBps));
        _requestVote();
        vm.warp(_voteEnd());
        _claim();
        assertEq(creator.balance, CrowdfundMath.share(amount, uint256(aBps) + bBps));
        _requestVote();
        vm.warp(_voteEnd());
        _claim();

        assertEq(creator.balance, amount);
        assertEq(address(campaign).balance, 0);
        _assertState(Campaign.State.Completed);
    }

    function testFuzz_CancelledRefundsNeverExceedWhatIsLeft(uint96 a, uint96 b) public {
        // From 1 gwei up: a 1-wei backer's share of what is left rounds down to 0 (NothingToRefund).
        a = uint96(bound(a, 1 gwei, 1e24));
        b = uint96(bound(b, GOAL, 1e24));
        vm.deal(alice, a);
        vm.deal(bob, b);
        _contribute(alice, a);
        _contribute(bob, b);
        _claim();
        _requestVote();
        _vote(bob, false);
        vm.warp(_voteEnd());
        uint256 left = address(campaign).balance;
        uint256 total = uint256(a) + b;

        vm.prank(alice);
        campaign.refund();
        vm.prank(bob);
        campaign.refund();

        assertEq(alice.balance, Math.mulDiv(a, left, total));
        assertEq(bob.balance, Math.mulDiv(b, left, total));
        // Each refund rounds down by less than 1 wei, so at most 1 wei per backer stays behind.
        assertLe(address(campaign).balance, 2);
    }
}

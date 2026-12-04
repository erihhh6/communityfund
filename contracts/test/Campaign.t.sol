// SPDX-License-Identifier: MIT
pragma solidity ^0.8.31;

import {Test} from "forge-std/Test.sol";
import {ReentrancyGuard} from "@openzeppelin/contracts/utils/ReentrancyGuard.sol";
import {Campaign} from "../src/Campaign.sol";
import {CampaignFactory} from "../src/CampaignFactory.sol";
import {SupporterNFT} from "../src/SupporterNFT.sol";
import {CrowdfundMath} from "../src/libraries/CrowdfundMath.sol";

/// @dev Donează, apoi, când primește refund-ul, încearcă să mai ceară o dată din `receive`.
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

/// @dev Contract fără `receive`: orice ETH trimis spre el eșuează.
contract RejectEther {}

contract CampaignTest is Test {
    CampaignFactory internal factory;
    SupporterNFT internal nft;
    Campaign internal campaign;

    address internal creator = makeAddr("creator");
    address internal alice = makeAddr("alice");
    address internal bob = makeAddr("bob");

    uint256 internal constant GOAL = 10 ether;
    uint256 internal constant DURATION = 7 days;
    uint256 internal deadline;

    function setUp() public {
        factory = new CampaignFactory();
        nft = factory.nft();

        vm.prank(creator);
        campaign = Campaign(payable(factory.createCampaign("Titlu", "Descriere", "ipfs://cid", GOAL, DURATION)));
        deadline = block.timestamp + DURATION;

        vm.deal(alice, 100 ether);
        vm.deal(bob, 100 ether);
    }

    // ------------------------------------------------------------------ helpers

    function _contribute(address backer, uint256 amount) internal {
        vm.prank(backer);
        campaign.contribute{value: amount}();
    }

    function _reachGoal() internal {
        _contribute(alice, 6 ether);
        _contribute(bob, 4 ether);
    }

    function _wrongState(Campaign.State expected, Campaign.State actual) internal pure returns (bytes memory) {
        return abi.encodeWithSelector(Campaign.WrongState.selector, expected, actual);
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
        vm.expectRevert(_wrongState(Campaign.State.Active, Campaign.State.Failed));
        _contribute(alice, 1 ether);
    }

    function test_RevertWhen_ContributeAfterWithdraw() public {
        _reachGoal();
        vm.prank(creator);
        campaign.withdraw();

        vm.expectRevert(_wrongState(Campaign.State.Active, Campaign.State.Successful));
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
        assertEq(err, _wrongState(Campaign.State.Active, Campaign.State.Failed));
    }

    // ------------------------------------------------------------------ withdraw

    function test_RevertWhen_WithdrawByNonCreator() public {
        _reachGoal();
        vm.prank(alice);
        vm.expectRevert(Campaign.NotCreator.selector);
        campaign.withdraw();
    }

    function test_RevertWhen_WithdrawBeforeGoal() public {
        _contribute(alice, GOAL - 1);
        vm.prank(creator);
        vm.expectRevert(Campaign.GoalNotReached.selector);
        campaign.withdraw();
    }

    function test_Withdraw_TransfersWholeBalance() public {
        _reachGoal();
        _contribute(alice, 1 ether);

        vm.expectEmit(true, false, false, true, address(campaign));
        emit Campaign.Withdrawn(creator, GOAL + 1 ether);
        vm.prank(creator);
        campaign.withdraw();

        assertEq(creator.balance, GOAL + 1 ether);
        assertEq(address(campaign).balance, 0);
        assertTrue(campaign.withdrawn());
    }

    function test_Withdraw_AfterDeadline() public {
        _reachGoal();
        vm.warp(deadline + 1 days);

        vm.prank(creator);
        campaign.withdraw();

        assertEq(creator.balance, GOAL);
    }

    function test_RevertWhen_WithdrawTwice() public {
        _reachGoal();
        vm.startPrank(creator);
        campaign.withdraw();

        vm.expectRevert(Campaign.AlreadyWithdrawn.selector);
        campaign.withdraw();
        vm.stopPrank();
    }

    function test_RevertWhen_WithdrawToCreatorThatRejectsEther() public {
        address rejecter = address(new RejectEther());
        vm.prank(rejecter);
        Campaign c = Campaign(payable(factory.createCampaign("T", "", "", 1 ether, 1 days)));
        vm.prank(alice);
        c.contribute{value: 1 ether}();

        vm.prank(rejecter);
        vm.expectRevert(Campaign.TransferFailed.selector);
        c.withdraw();
    }

    // ------------------------------------------------------------------ refund

    function test_RevertWhen_RefundWhileActive() public {
        _contribute(alice, 1 ether);
        vm.prank(alice);
        vm.expectRevert(_wrongState(Campaign.State.Failed, Campaign.State.Active));
        campaign.refund();
    }

    function test_RevertWhen_RefundAfterSuccess() public {
        _reachGoal();
        vm.warp(deadline);
        vm.prank(alice);
        vm.expectRevert(_wrongState(Campaign.State.Failed, Campaign.State.Successful));
        campaign.refund();
    }

    function test_Refund_ReturnsExactAmount() public {
        _contribute(alice, 1 ether);
        _contribute(alice, 0.5 ether);
        _contribute(bob, 2 ether);
        vm.warp(deadline);
        uint256 balanceBefore = alice.balance;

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

    // ------------------------------------------------------------------ state

    function test_State_ActiveBeforeDeadlineEvenWithGoalReached() public {
        _assertState(Campaign.State.Active);
        _reachGoal();
        _assertState(Campaign.State.Active);
        vm.warp(deadline - 1);
        _assertState(Campaign.State.Active);
    }

    function test_State_SuccessfulAfterWithdraw() public {
        _reachGoal();
        vm.prank(creator);
        campaign.withdraw();
        _assertState(Campaign.State.Successful);
    }

    function test_State_SuccessfulAfterDeadlineWithGoal() public {
        _reachGoal();
        vm.warp(deadline);
        _assertState(Campaign.State.Successful);
    }

    function test_State_FailedAfterDeadlineWithoutGoal() public {
        _contribute(alice, GOAL - 1);
        vm.warp(deadline);
        _assertState(Campaign.State.Failed);
    }

    // ------------------------------------------------------------------ views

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

    function test_GetSummary() public {
        _contribute(alice, 1 ether);
        Campaign.Summary memory s = campaign.getSummary();

        assertEq(s.creator, creator);
        assertEq(s.title, "Titlu");
        assertEq(s.description, "Descriere");
        assertEq(s.imageURI, "ipfs://cid");
        assertEq(s.goal, GOAL);
        assertEq(s.raised, 1 ether);
        assertEq(s.deadline, deadline);
        assertEq(s.backersCount, 1);
        assertFalse(s.withdrawn);
        assertEq(uint8(s.state), uint8(Campaign.State.Active));
    }

    function test_CrowdfundMath() public pure {
        assertEq(CrowdfundMath.percent(1, 0), 0);
        assertEq(CrowdfundMath.percent(1, 3), 33);
        assertEq(CrowdfundMath.percent(30, 20), 150);
        assertEq(CrowdfundMath.timeLeft(100, 40), 60);
        assertEq(CrowdfundMath.timeLeft(100, 100), 0);
        assertEq(CrowdfundMath.timeLeft(100, 150), 0);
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
}

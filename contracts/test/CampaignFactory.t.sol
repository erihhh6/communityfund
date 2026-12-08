// SPDX-License-Identifier: MIT
pragma solidity ^0.8.31;

import {Test} from "forge-std/Test.sol";
import {Campaign} from "../src/Campaign.sol";
import {CampaignFactory} from "../src/CampaignFactory.sol";
import {SupporterNFT} from "../src/SupporterNFT.sol";
import {AggregatorV3Interface} from "../src/interfaces/AggregatorV3Interface.sol";
import {CrowdfundMath} from "../src/libraries/CrowdfundMath.sol";
import {MockV3Aggregator} from "../src/mocks/MockV3Aggregator.sol";

contract CampaignFactoryTest is Test {
    CampaignFactory internal factory;
    address internal creator = makeAddr("creator");

    uint256 internal constant VOTING = 2 days;
    uint256 internal constant TIMEOUT = 10 days;

    MockV3Aggregator internal feed;

    uint256 internal constant MAX_AGE = 1 hours;
    int256 internal constant PRICE = 3000e8; // 3000 USD per ETH, 8 decimals

    function setUp() public {
        // Start at a realistic time, so "updatedAt = now - MAX_AGE - 1" does not underflow.
        vm.warp(1_700_000_000);
        feed = new MockV3Aggregator(8, PRICE);
        factory = new CampaignFactory(VOTING, TIMEOUT, feed, MAX_AGE);
    }

    function _createUsd(uint256 goalUsd) internal returns (address) {
        vm.prank(creator);
        return factory.createCampaignUsd("Titlu", "", "", goalUsd, 7 days, _milestones(4000, 6000));
    }

    function _milestones(uint16 first, uint16 second) internal pure returns (Campaign.MilestoneInput[] memory list) {
        list = new Campaign.MilestoneInput[](2);
        list[0] = Campaign.MilestoneInput("First", first);
        list[1] = Campaign.MilestoneInput("Second", second);
    }

    function _create(string memory title, uint256 goal, uint256 duration) internal returns (address) {
        vm.prank(creator);
        return factory.createCampaign(title, "Descriere", "ipfs://cid", goal, duration, _milestones(4000, 6000));
    }

    function _createWith(Campaign.MilestoneInput[] memory milestones) internal returns (address) {
        vm.prank(creator);
        return factory.createCampaign("Titlu", "", "", 1 ether, 1 days, milestones);
    }

    function test_Constructor_DeploysSupporterNFTAndStoresPeriods() public view {
        SupporterNFT nft = factory.nft();
        assertEq(nft.factory(), address(factory));
        assertEq(nft.name(), "CrowdFund Supporter");
        assertEq(nft.symbol(), "CFS");
        assertEq(factory.votingPeriod(), VOTING);
        assertEq(factory.milestoneTimeout(), TIMEOUT);
    }

    function test_RevertWhen_ConstructorGetsZeroPeriod() public {
        vm.expectRevert(CampaignFactory.InvalidPeriod.selector);
        new CampaignFactory(0, TIMEOUT, feed, MAX_AGE);
        vm.expectRevert(CampaignFactory.InvalidPeriod.selector);
        new CampaignFactory(VOTING, 0, feed, MAX_AGE);
        vm.expectRevert(CampaignFactory.InvalidPeriod.selector);
        new CampaignFactory(VOTING, TIMEOUT, feed, 0);
    }

    function test_RevertWhen_ConstructorGetsNoPriceFeed() public {
        vm.expectRevert(CampaignFactory.InvalidPriceFeed.selector);
        new CampaignFactory(VOTING, TIMEOUT, AggregatorV3Interface(address(0)), MAX_AGE);
    }

    // ------------------------------------------------------------------ USD goals (Chainlink)

    function test_Constructor_StoresPriceFeed() public view {
        assertEq(address(factory.priceFeed()), address(feed));
        assertEq(factory.maxPriceAge(), MAX_AGE);
        (uint256 price, uint8 decimals) = factory.latestPrice();
        assertEq(price, 3000e8);
        assertEq(decimals, 8);
    }

    function test_CreateCampaignUsd_ConvertsGoalOnce() public {
        // 15 000 USD at 3000 USD/ETH = 5 ETH
        Campaign c = Campaign(payable(_createUsd(1_500_000)));
        assertEq(c.goal(), 5 ether);
        assertEq(c.goalUsd(), 1_500_000);
        assertEq(c.getSummary().goalUsd, 1_500_000);

        // A later price change does not move the goal: the rules stay in ETH.
        feed.updateAnswer(1500e8);
        assertEq(c.goal(), 5 ether);
        assertEq(Campaign(payable(_createUsd(1_500_000))).goal(), 10 ether);
    }

    function test_CreateCampaignUsd_RoundsGoalUp() public {
        // 1 cent at 3000 USD/ETH = 1e18 / 300 000 wei = 3 333 333 333 333.33... -> rounded up
        assertEq(Campaign(payable(_createUsd(1))).goal(), 3_333_333_333_334);
    }

    function test_CreateCampaignUsd_EmitsEventWithWeiGoal() public {
        address expected = vm.computeCreateAddress(address(factory), vm.getNonce(address(factory)));
        vm.expectEmit(true, true, false, true, address(factory));
        emit CampaignFactory.CampaignCreated(expected, creator, 1 ether, block.timestamp + 7 days);
        _createUsd(300_000);
    }

    function test_RevertWhen_CreateCampaignUsdWithZeroGoal() public {
        vm.expectRevert(CampaignFactory.InvalidGoal.selector);
        _createUsd(0);
    }

    function test_RevertWhen_PriceIsNotPositive() public {
        feed.updateAnswer(0);
        vm.expectRevert(abi.encodeWithSelector(CampaignFactory.InvalidPrice.selector, int256(0)));
        _createUsd(100);

        feed.updateAnswer(-1);
        vm.expectRevert(abi.encodeWithSelector(CampaignFactory.InvalidPrice.selector, int256(-1)));
        factory.ethToUsd(1 ether);
    }

    function test_RevertWhen_PriceIsStale() public {
        uint256 updatedAt = block.timestamp - MAX_AGE - 1;
        feed.updateRoundData(PRICE, updatedAt);
        vm.expectRevert(abi.encodeWithSelector(CampaignFactory.StalePrice.selector, updatedAt));
        _createUsd(100);
    }

    function test_PriceExactlyMaxAgeOldIsAccepted() public {
        feed.updateRoundData(PRICE, block.timestamp - MAX_AGE);
        assertEq(Campaign(payable(_createUsd(300_000))).goal(), 1 ether);
    }

    function test_RevertWhen_PriceHasNoTimestamp() public {
        vm.mockCall(
            address(feed),
            abi.encodeCall(AggregatorV3Interface.latestRoundData, ()),
            abi.encode(uint80(1), PRICE, uint256(0), uint256(0), uint80(1))
        );
        vm.expectRevert(abi.encodeWithSelector(CampaignFactory.StalePrice.selector, uint256(0)));
        factory.latestPrice();
    }

    function test_EthToUsd() public view {
        assertEq(factory.ethToUsd(1 ether), 300_000); // 3000.00 USD
        assertEq(factory.ethToUsd(0.5 ether), 150_000);
        assertEq(factory.ethToUsd(0), 0);
    }

    function testFuzz_UsdRoundTrip(uint256 goalUsd, uint256 price) public {
        goalUsd = bound(goalUsd, 1, 1e12); // up to 10 billion USD
        price = bound(price, 1e8, 1e14); // 1 to 1 000 000 USD per ETH
        // forge-lint: disable-next-line(unsafe-typecast)
        feed.updateAnswer(int256(price));

        uint256 goalWei = Campaign(payable(_createUsd(goalUsd))).goal();
        // The goal is rounded up, so it is worth at least the USD amount, and at most 1 wei more.
        assertGe(CrowdfundMath.weiToUsd(goalWei, price, 8), goalUsd);
        assertLt(CrowdfundMath.weiToUsd(goalWei - 1, price, 8), goalUsd);
    }

    function test_CreateCampaign() public {
        address expected = vm.computeCreateAddress(address(factory), vm.getNonce(address(factory)));
        uint256 deadline = block.timestamp + 7 days;

        vm.expectEmit(true, true, false, true, address(factory));
        emit CampaignFactory.CampaignCreated(expected, creator, 5 ether, deadline);
        address addr = _create("Titlu", 5 ether, 7 days);

        assertEq(addr, expected);
        assertTrue(factory.isCampaign(addr));
        assertFalse(factory.isCampaign(makeAddr("random")));
        assertEq(factory.campaignCount(), 1);
        assertEq(factory.campaigns(0), addr);
        assertEq(factory.getCampaigns()[0], addr);

        Campaign c = Campaign(payable(addr));
        assertEq(c.creator(), creator);
        assertEq(c.factory(), address(factory));
        assertEq(address(c.nft()), address(factory.nft()));
        assertEq(c.title(), "Titlu");
        assertEq(c.description(), "Descriere");
        assertEq(c.imageURI(), "ipfs://cid");
        assertEq(c.goal(), 5 ether);
        assertEq(c.deadline(), deadline);
        assertEq(c.votingPeriod(), VOTING);
        assertEq(c.milestoneTimeout(), TIMEOUT);
        assertEq(c.milestoneCount(), 2);
        assertEq(c.getMilestones()[0].title, "First");
        assertEq(c.getMilestones()[1].bps, 6000);
    }

    function test_RevertWhen_EmptyTitle() public {
        vm.expectRevert(CampaignFactory.EmptyTitle.selector);
        _create("", 1 ether, 1 days);
    }

    function test_RevertWhen_ZeroGoal() public {
        vm.expectRevert(CampaignFactory.InvalidGoal.selector);
        _create("Titlu", 0, 1 days);
    }

    function test_RevertWhen_DurationTooShort() public {
        uint256 duration = factory.MIN_DURATION() - 1;
        vm.expectRevert(abi.encodeWithSelector(CampaignFactory.InvalidDuration.selector, duration));
        _create("Titlu", 1 ether, duration);
    }

    function test_RevertWhen_DurationTooLong() public {
        uint256 duration = factory.MAX_DURATION() + 1;
        vm.expectRevert(abi.encodeWithSelector(CampaignFactory.InvalidDuration.selector, duration));
        _create("Titlu", 1 ether, duration);
    }

    function testFuzz_CreateCampaign_AcceptsValidDuration(uint256 duration) public {
        duration = bound(duration, factory.MIN_DURATION(), factory.MAX_DURATION());
        address addr = _create("Titlu", 1 ether, duration);
        assertEq(Campaign(payable(addr)).deadline(), block.timestamp + duration);
    }

    // ------------------------------------------------------------------ milestone validation

    function test_RevertWhen_NoMilestones() public {
        vm.expectRevert(Campaign.InvalidMilestones.selector);
        _createWith(new Campaign.MilestoneInput[](0));
    }

    function test_RevertWhen_TooManyMilestones() public {
        Campaign.MilestoneInput[] memory list = new Campaign.MilestoneInput[](6);
        for (uint256 i = 0; i < 6; i++) {
            list[i] = Campaign.MilestoneInput("M", i == 0 ? 5000 : 1000);
        }
        vm.expectRevert(Campaign.InvalidMilestones.selector);
        _createWith(list);
    }

    function test_RevertWhen_SharesDoNotAddUpTo100Percent() public {
        vm.expectRevert(Campaign.InvalidMilestones.selector);
        _createWith(_milestones(4000, 5999));
        vm.expectRevert(Campaign.InvalidMilestones.selector);
        _createWith(_milestones(4000, 6001));
    }

    function test_RevertWhen_MilestoneHasZeroShare() public {
        vm.expectRevert(Campaign.InvalidMilestones.selector);
        _createWith(_milestones(0, 10_000));
    }

    function test_RevertWhen_MilestoneHasEmptyTitle() public {
        Campaign.MilestoneInput[] memory list = _milestones(4000, 6000);
        list[1].title = "";
        vm.expectRevert(Campaign.InvalidMilestones.selector);
        _createWith(list);
    }

    function test_AcceptsFiveMilestones() public {
        Campaign.MilestoneInput[] memory list = new Campaign.MilestoneInput[](5);
        for (uint256 i = 0; i < 5; i++) {
            list[i] = Campaign.MilestoneInput("M", 2000);
        }
        assertEq(Campaign(payable(_createWith(list))).milestoneCount(), 5);
    }

    // ------------------------------------------------------------------ views

    function test_GetCampaignsByCreator() public {
        address first = _create("A", 1 ether, 1 days);
        address second = _create("B", 1 ether, 1 days);
        address other = makeAddr("other");
        vm.prank(other);
        address third = factory.createCampaign("C", "", "", 1 ether, 1 days, _milestones(5000, 5000));

        address[] memory mine = factory.getCampaignsByCreator(creator);
        assertEq(mine.length, 2);
        assertEq(mine[0], first);
        assertEq(mine[1], second);

        address[] memory theirs = factory.getCampaignsByCreator(other);
        assertEq(theirs.length, 1);
        assertEq(theirs[0], third);

        assertEq(factory.getCampaignsByCreator(makeAddr("nobody")).length, 0);
        assertEq(factory.campaignCount(), 3);
    }
}

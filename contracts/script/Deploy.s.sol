// SPDX-License-Identifier: MIT
pragma solidity ^0.8.31;

import {Script, console} from "forge-std/Script.sol";
import {CampaignFactory} from "../src/CampaignFactory.sol";
import {AggregatorV3Interface} from "../src/interfaces/AggregatorV3Interface.sol";
import {MockV3Aggregator} from "../src/mocks/MockV3Aggregator.sol";

/// @notice Deploys CampaignFactory, which in turn deploys SupporterNFT.
/// @dev anvil:   forge script script/Deploy.s.sol --rpc-url anvil --broadcast --private-key $ANVIL_KEY
///      Sepolia: forge script script/Deploy.s.sol --rpc-url sepolia --account sepolia-dev --broadcast --verify
///      On anvil the milestone periods are minutes, so a full demo fits in one session, and the
///      ETH/USD price comes from a MockV3Aggregator fixed at 3000 USD.
///      On any other network the Chainlink feed is read from the environment (contracts/.env):
///        ETH_USD_FEED   address of the ETH/USD proxy, from docs.chain.link (Data Feeds -> Price Feeds)
///        PRICE_MAX_AGE  maximum price age in seconds: the feed's heartbeat plus a small margin
contract Deploy is Script {
    int256 public constant MOCK_ETH_USD = 3000e8;
    uint8 public constant MOCK_DECIMALS = 8;

    function run() external returns (CampaignFactory factory) {
        bool local = block.chainid == 31337;
        uint256 votingPeriod = local ? 2 minutes : 3 days;
        // On anvil it must outlast the seeded matching round (10 minutes), or the demo campaigns
        // would be cancelled before they could claim their matching.
        uint256 milestoneTimeout = local ? 30 minutes : 30 days;

        AggregatorV3Interface feed;
        uint256 maxPriceAge;
        if (!local) {
            feed = AggregatorV3Interface(vm.envAddress("ETH_USD_FEED"));
            maxPriceAge = vm.envUint("PRICE_MAX_AGE");
        }

        vm.startBroadcast();
        if (local) {
            feed = new MockV3Aggregator(MOCK_DECIMALS, MOCK_ETH_USD);
            maxPriceAge = 1 hours; // the mock always reports the current block, so it is never stale
        }
        factory = new CampaignFactory(votingPeriod, milestoneTimeout, feed, maxPriceAge);
        vm.stopBroadcast();

        console.log("CampaignFactory:  ", address(factory));
        console.log("SupporterNFT:     ", address(factory.nft()));
        console.log("ETH/USD feed:     ", address(feed));
        console.log("Voting period:    ", votingPeriod);
        console.log("Milestone timeout:", milestoneTimeout);
        console.log("Max price age:    ", maxPriceAge);
    }
}

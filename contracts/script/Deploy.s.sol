// SPDX-License-Identifier: MIT
pragma solidity ^0.8.31;

import {Script, console} from "forge-std/Script.sol";
import {CampaignFactory} from "../src/CampaignFactory.sol";

/// @notice Deploys CampaignFactory, which in turn deploys SupporterNFT.
/// @dev anvil:   forge script script/Deploy.s.sol --rpc-url anvil --broadcast --private-key $ANVIL_KEY
///      Sepolia: forge script script/Deploy.s.sol --rpc-url sepolia --account sepolia-dev --broadcast --verify
///      On anvil the milestone periods are minutes, so a full demo fits in one session.
contract Deploy is Script {
    function run() external returns (CampaignFactory factory) {
        bool local = block.chainid == 31337;
        uint256 votingPeriod = local ? 2 minutes : 3 days;
        uint256 milestoneTimeout = local ? 10 minutes : 30 days;

        vm.startBroadcast();
        factory = new CampaignFactory(votingPeriod, milestoneTimeout);
        vm.stopBroadcast();

        console.log("CampaignFactory:  ", address(factory));
        console.log("SupporterNFT:     ", address(factory.nft()));
        console.log("Voting period:    ", votingPeriod);
        console.log("Milestone timeout:", milestoneTimeout);
    }
}

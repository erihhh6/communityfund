// SPDX-License-Identifier: MIT
pragma solidity ^0.8.31;

import {Script, console} from "forge-std/Script.sol";
import {CampaignFactory} from "../src/CampaignFactory.sol";

/// @notice Deploy-ează CampaignFactory, care la rândul lui deploy-ează SupporterNFT.
/// @dev anvil:   forge script script/Deploy.s.sol --rpc-url anvil --broadcast --private-key $ANVIL_KEY
///      Sepolia: forge script script/Deploy.s.sol --rpc-url sepolia --account sepolia-dev --broadcast --verify
contract Deploy is Script {
    function run() external returns (CampaignFactory factory) {
        vm.startBroadcast();
        factory = new CampaignFactory();
        vm.stopBroadcast();

        console.log("CampaignFactory:", address(factory));
        console.log("SupporterNFT:   ", address(factory.nft()));
    }
}

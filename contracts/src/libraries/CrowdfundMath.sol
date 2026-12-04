// SPDX-License-Identifier: MIT
pragma solidity ^0.8.31;

/// @title CrowdfundMath
/// @notice Calcule pure folosite de campanii: procentul strâns și timpul rămas.
library CrowdfundMath {
    /// @notice Cât la sută reprezintă `part` din `whole`, rotunjit în jos.
    /// @dev Întoarce 0 dacă `whole == 0`. Poate depăși 100 când o campanie strânge peste țintă.
    function percent(uint256 part, uint256 whole) internal pure returns (uint256) {
        if (whole == 0) return 0;
        return (part * 100) / whole;
    }

    /// @notice Secundele rămase până la `deadline`, sau 0 dacă termenul a trecut.
    function timeLeft(uint256 deadline, uint256 nowTs) internal pure returns (uint256) {
        return nowTs >= deadline ? 0 : deadline - nowTs;
    }
}

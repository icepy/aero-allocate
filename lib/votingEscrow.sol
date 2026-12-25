// SPDX-License-Identifier: UNLICENSED VotingEscrow 0xBF7977E1521e9a3032bf7243Ee4712f311f13915 
pragma solidity >=0.8.4 <0.10.0;

library IVotingEscrow {
    type DepositType is uint8;

    struct Admins {
        address vpmAdmin;
        address artProxyAdmin;
        address burnFeesAdmin;
        address feesBurner;
    }

    struct Checkpoint {
        uint256 fromTimestamp;
        address owner;
        uint256 delegatedBalance;
        uint256 delegatee;
    }

    struct Contracts {
        address token;
        address voter;
        address artProxy;
        address voterPaymentsModule;
    }

    struct DestinationDelta {
        uint256 tokenId;
        uint128 amount;
        address recipient;
    }

    struct GlobalPoint {
        int128 bias;
        int128 slope;
        uint48 ts;
        uint128 permanentStakeBalance;
    }

    struct SourceDelta {
        uint256 tokenId;
        uint128 amount;
    }

    struct StakedBalance {
        uint128 amount;
        uint48 end;
        bool isPermanent;
    }

    struct UserPoint {
        int128 bias;
        int128 slope;
        uint48 ts;
        uint128 permanent;
    }
}

interface VotingEscrow {
    error AccessControlBadConfirmation();
    error AccessControlUnauthorizedAccount(address account, bytes32 neededRole);
    error AccumulatorCannotBeSource();
    error AmountExceedsAccumulator();
    error AmountExceedsCap();
    error AmountExceedsStake(uint256 tokenId);
    error BalanceMismatch();
    error ERC721EnumerableForbiddenBatchMint();
    error ERC721IncorrectOwner(address sender, uint256 tokenId, address owner);
    error ERC721InsufficientApproval(address operator, uint256 tokenId);
    error ERC721InvalidApprover(address approver);
    error ERC721InvalidOperator(address operator);
    error ERC721InvalidOwner(address owner);
    error ERC721InvalidReceiver(address receiver);
    error ERC721InvalidSender(address sender);
    error ERC721NonexistentToken(uint256 tokenId);
    error ERC721OutOfBoundsIndex(address owner, uint256 index);
    error FutureLookup(uint256 timestamp, uint48 clock);
    error InvalidNonce();
    error InvalidShortString();
    error InvalidSignature();
    error InvalidSignatureS();
    error LastRoleHolder(bytes32 role);
    error NonMintRecipientNotAllowed(uint256 tokenId);
    error NotPermanentStake();
    error NotVoterPaymentsModule();
    error OwnershipChange();
    error PermanentStake();
    error ReentrancyGuardReentrantCall();
    error SafeCastOverflow();
    error SafeERC20FailedOperation(address token);
    error SignatureExpired();
    error StakeAlreadyFunded();
    error StakeExpired();
    error StakeNotExpired();
    error StakeNotFunded();
    error StakingPeriodNotAllowed();
    error StakingPeriodNotInFuture();
    error StakingPeriodTooLong();
    error StringTooLong(string str);
    error UnlockTimeReduction();
    error ZeroAddress();
    error ZeroAmount();

    event Approval(address indexed owner, address indexed approved, uint256 indexed tokenId);
    event ApprovalForAll(address indexed owner, address indexed operator, bool approved);
    event ArtProxyUpdated(address indexed newProxy);
    event BatchMetadataUpdate(uint256 _fromTokenId, uint256 _toTokenId);
    event Burn(uint128 amount);
    event DelegateChanged(address indexed _delegator, uint256 indexed _fromDelegate, uint256 indexed _toDelegate);
    event DelegateVotesChanged(address indexed _delegate, uint256 _previousBalance, uint256 _newBalance);
    event Deposit(
        address indexed provider,
        uint256 indexed tokenId,
        IVotingEscrow.DepositType indexed depositType,
        uint128 value,
        uint256 unstakeTime,
        uint256 ts
    );
    event DowngradeFromPermanentStake(address indexed owner, uint256 indexed tokenId, uint128 amount, uint256 ts);
    event EIP712DomainChanged();
    event MetadataUpdate(uint256 _tokenId);
    event Rebalance(IVotingEscrow.SourceDelta[] sources, IVotingEscrow.DestinationDelta[] destinations);
    event RoleAdminChanged(bytes32 indexed role, bytes32 indexed previousAdminRole, bytes32 indexed newAdminRole);
    event RoleGranted(bytes32 indexed role, address indexed account, address indexed sender);
    event RoleRevoked(bytes32 indexed role, address indexed account, address indexed sender);
    event Supply(uint128 supply);
    event Transfer(address indexed from, address indexed to, uint256 indexed tokenId);
    event UpgradeToPermanentStake(address indexed owner, uint256 indexed tokenId, uint128 amount, uint256 ts);
    event Withdraw(address indexed provider, uint256 indexed tokenId, uint128 value, uint256 ts);

    function ART_PROXY_ADMIN_ROLE() external view returns (bytes32);
    function BURN_FEES_ADMIN_ROLE() external view returns (bytes32);
    function BURN_FEES_ROLE() external view returns (bytes32);
    function CLOCK_MODE() external pure returns (string memory);
    function DEFAULT_ADMIN_ROLE() external view returns (bytes32);
    function DELEGATION_TYPEHASH() external view returns (bytes32);
    function TOKEN() external view returns (address);
    function VERSION() external view returns (string memory);
    function VOTER() external view returns (address);
    function VPM_ADMIN_ROLE() external view returns (bytes32);
    function VPM_ROLE() external view returns (bytes32);
    function approve(address to, uint256 tokenId) external;
    function artProxy() external view returns (address);
    function balanceOf(address owner) external view returns (uint256);
    function balanceOfNFT(uint256 _tokenId) external view returns (uint256);
    function balanceOfNFTAt(uint256 _tokenId, uint256 _t) external view returns (uint256);
    function burnFees(uint128 _amount) external;
    function checkpoint() external;
    function checkpoints(uint256 _tokenId, uint48 _index) external view returns (IVotingEscrow.Checkpoint memory);
    function clock() external view returns (uint48);
    function createStake(uint128 _value, uint48 _stakingWeeks, bool _isPermanent) external returns (uint256 _tokenId);
    function delegate(uint256 _delegator, uint256 _delegatee) external;
    function delegateBySig(
        uint256 _delegator,
        uint256 _delegatee,
        uint256 _nonce,
        uint256 _expiry,
        uint8 _v,
        bytes32 _r,
        bytes32 _s
    ) external;
    function delegates(uint256 _delegator) external view returns (uint256);
    function downgradeFromPermanentStake(uint256 _tokenId) external;
    function eip712Domain()
        external
        view
        returns (
            bytes1 fields,
            string memory name,
            string memory version,
            uint256 chainId,
            address verifyingContract,
            bytes32 salt,
            uint256[] memory extensions
        );
    function epoch() external view returns (uint256);
    function getApproved(uint256 tokenId) external view returns (address);
    function getPastTotalSupply(uint256 _timestamp) external view returns (uint256);
    function getPastVotes(address _account, uint256 _tokenId, uint256 _timestamp) external view returns (uint256);
    function getRoleAdmin(bytes32 role) external view returns (bytes32);
    function getRoleMember(bytes32 role, uint256 index) external view returns (address);
    function getRoleMemberCount(bytes32 role) external view returns (uint256);
    function getRoleMembers(bytes32 role) external view returns (address[] memory);
    function grantRole(bytes32 role, address account) external;
    function hasRole(bytes32 role, address account) external view returns (bool);
    function increaseStakeAmount(uint256 _tokenId, uint128 _value) external;
    function increaseStakingPeriod(uint256 _tokenId, uint48 _stakingWeeks) external;
    function isApprovedForAll(address owner, address operator) external view returns (bool);
    function isAuthorized(address _spender, uint256 _tokenId) external view returns (bool);
    function isAuthorizedVPM(address _account) external view returns (bool _authorized);
    function isAuthorizedVPMForToken(address _vpm, uint256 _tokenId) external view returns (bool _authorized);
    function name() external view returns (string memory);
    function nonces(address _account) external view returns (uint256 _nonce);
    function numCheckpoints(uint256 _tokenId) external view returns (uint48 _numCheckpoints);
    function ownerOf(uint256 tokenId) external view returns (address);
    function ownershipChange(uint256 _tokenId) external view returns (uint256 _block);
    function permanentStakeBalance() external view returns (uint128);
    function pointHistory(uint256 _loc) external view returns (IVotingEscrow.GlobalPoint memory);
    function rebalanceUnderlying(
        IVotingEscrow.SourceDelta[] memory _sources,
        IVotingEscrow.DestinationDelta[] memory _destinations
    ) external returns (uint256[] memory _mintedIds);
    function renounceRole(bytes32 role, address callerConfirmation) external;
    function reviveStake(uint256 _tokenId, uint128 _value, uint48 _stakingWeeks, bool _isPermanent) external;
    function revokeRole(bytes32 role, address account) external;
    function safeTransferFrom(address from, address to, uint256 tokenId) external;
    function safeTransferFrom(address from, address to, uint256 tokenId, bytes memory data) external;
    function setApprovalForAll(address operator, bool approved) external;
    function setArtProxy(address _proxy) external;
    function slopeChanges(uint48 _timestamp) external view returns (int128 _slopeChange);
    function staked(uint256 _tokenId) external view returns (IVotingEscrow.StakedBalance memory);
    function supply() external view returns (uint128);
    function supportsInterface(bytes4 _interfaceID) external view returns (bool);
    function symbol() external view returns (string memory);
    function tokenByIndex(uint256 index) external view returns (uint256);
    function tokenId() external view returns (uint256);
    function tokenOfOwnerByIndex(address owner, uint256 index) external view returns (uint256);
    function tokenURI(uint256 _tokenId) external view returns (string memory);
    function totalSupply() external view returns (uint256);
    function totalVotingPower() external view returns (uint256);
    function totalVotingPowerAt(uint256 _timestamp) external view returns (uint256);
    function transferFrom(address from, address to, uint256 tokenId) external;
    function upgradeToPermanentStake(uint256 _tokenId) external;
    function userPointEpoch(uint256 _tokenId) external view returns (uint256 _epoch);
    function userPointHistory(uint256 _tokenId, uint256 _loc) external view returns (IVotingEscrow.UserPoint memory);
    function withdraw(uint256 _tokenId, address _recipient) external;
}

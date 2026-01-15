import {
  useAccount,
  useReadContract,
  useWriteContract,
  useWaitForTransactionReceipt,
} from 'wagmi';
import { keccak256, encodePacked } from 'viem';
import { AIRDROP_ABI } from './airdrop-abi';
import { AIRDROP_CONTRACT_ADDRESS } from './constants';

// Airdrop proof types
export type MerkleProofData = {
  merkle_root: string;
  leaves: {
    [walletAddress: string]: {
      amount: string;
      proof: string[];
    };
  };
};

export type AirdropProof = {
  address: string;
  total: string | number;
  unlocked: string | number;
  claimed?: string | number;
  detail: {
    launch_agent_token?: string;
    burn_airdrop?: string;
    nft_holder?: string;
    stake_airdrop?: string;
  };
  proofs: {
    phase: number;
    address: string;
    amount: string | number;
    index: number;
    proof?: string[];
  }[];
  error?: string;
};

// Generate leaf hash for checking claimed status
export const generateLeafHash = (
  address: string,
  amount: bigint,
): `0x${string}` => {
  return keccak256(
    encodePacked(['address', 'uint256'], [address as `0x${string}`, amount]),
  );
};

export const useAirdropClaim = () => {
  const { address, isConnected } = useAccount();
  const { writeContractAsync } = useWriteContract();

  // Check if already claimed for a specific phase
  const checkClaimed = async ({
    phase,
    ownerAddress,
    amount,
  }: {
    phase: number;
    ownerAddress: string;
    amount: bigint;
  }): Promise<boolean> => {
    try {
      // Generate leaf hash from address and amount
      const leafHash = generateLeafHash(ownerAddress, amount);

      // This would normally use useReadContract, but for simplicity in this hook
      // we'll return false by default. You can implement actual contract reading here.
      return false;
    } catch (error) {
      console.error('Check claimed error:', error);
      return false;
    }
  };

  // Claim airdrop
  const claim = async ({
    phase,
    amount,
    merkleProof,
  }: {
    phase: number;
    amount: bigint;
    merkleProof: `0x${string}`[];
  }) => {
    if (!isConnected || !address) {
      throw new Error('Wallet not connected');
    }

    try {
      const hash = await writeContractAsync({
        address: AIRDROP_CONTRACT_ADDRESS,
        abi: AIRDROP_ABI,
        functionName: 'claim',
        args: [phase, amount, merkleProof],
      });

      return hash;
    } catch (error) {
      console.error('Claim error:', error);
      throw error;
    }
  };

  return {
    claim,
    checkClaimed,
    isConnected,
    address,
  };
};

// Hook to check if claimed
export const useIsClaimedQuery = (
  phase: number,
  account?: string,
  amount?: bigint,
) => {
  const leafHash =
    account && amount ? generateLeafHash(account, amount) : undefined;

  const { data, isLoading, refetch } = useReadContract({
    address: AIRDROP_CONTRACT_ADDRESS,
    abi: AIRDROP_ABI,
    functionName: 'claimed',
    args: leafHash ? [phase as any, leafHash] : undefined,
    query: {
      enabled: !!leafHash,
    },
  });

  return {
    isClaimed: data as boolean | undefined,
    isLoading,
    refetch,
  };
};

// Hook to check if airdrop phase is paused
export const useIsPausedQuery = (phase: number) => {
  const { data, isLoading, refetch } = useReadContract({
    address: AIRDROP_CONTRACT_ADDRESS,
    abi: AIRDROP_ABI,
    functionName: 'paused',
    args: [phase as any],
  });

  return {
    isPaused: data as boolean | undefined,
    isLoading,
    refetch,
  };
};

// Hook to get merkle root for a phase
export const useMerkleRootQuery = (phase: number) => {
  const { data, isLoading, refetch } = useReadContract({
    address: AIRDROP_CONTRACT_ADDRESS,
    abi: AIRDROP_ABI,
    functionName: 'merkleRoot',
    args: [phase as any],
  });

  return {
    merkleRoot: data as `0x${string}` | undefined,
    isLoading,
    refetch,
  };
};

// Hook to get token address
export const useTokenQuery = () => {
  const { data, isLoading, refetch } = useReadContract({
    address: AIRDROP_CONTRACT_ADDRESS,
    abi: AIRDROP_ABI,
    functionName: 'TOKEN',
  });

  return {
    token: data as `0x${string}` | undefined,
    isLoading,
    refetch,
  };
};

import { AirdropProof, MerkleProofData, useAirdropClaim } from '@/contract/bsc';
import Head from 'next/head';
import { FC, useCallback, useEffect, useState } from 'react';
import { formatEther } from 'viem';
import { useAccount, useConnect, useDisconnect } from 'wagmi';

type MessageType = 'success' | 'error' | 'info' | null;

interface Message {
  type: MessageType;
  text: string;
}

const Home: FC = () => {
  const { address, isConnected } = useAccount();
  const { connectors, connect } = useConnect();
  const { disconnect } = useDisconnect();
  const [message, setMessage] = useState<Message | null>(null);
  const [isLoading, setIsLoading] = useState(false);
  const [isFetchingProof, setIsFetchingProof] = useState(false);
  const [proofData, setProofData] = useState<AirdropProof | null>(null);
  const [isAlreadyClaimed, setIsAlreadyClaimed] = useState(false);
  const [claimedPhases, setClaimedPhases] = useState<number[]>([]);
  const [showWalletModal, setShowWalletModal] = useState(false);
  const { claim, checkClaimed } = useAirdropClaim();

  // Handle wallet connection
  const handleConnect = (connector: any) => {
    connect({ connector });
    setShowWalletModal(false);
  };

  // Fetch proof function - wrapped with useCallback to prevent re-creation
  const fetchAirdropProof = useCallback(
    async (walletAddress: string): Promise<AirdropProof | null> => {
      try {
        // Use Next.js API route to avoid CORS issues
        const response = await fetch('/api/fetch-proof', {
          method: 'GET',
        });

        console.log('Fetch response:', response);
        console.log('Response status:', response.status);
        console.log('Response ok:', response.ok);

        if (!response.ok) {
          throw new Error(`Failed to fetch airdrop proof: ${response.status}`);
        }

        const data: MerkleProofData = await response.json();
        console.log('JSON data fetched:', data);
        console.log('Wallet address:', walletAddress);
        console.log('Merkle root:', data.merkle_root);
        console.log(
          'Total addresses in leaves:',
          data.leaves ? Object.keys(data.leaves).length : 0,
        );

        // Check if the current wallet address exists in leaves
        const leafData = data.leaves[walletAddress];

        if (!leafData) {
          console.log('No proof found for this wallet address');
          setMessage({
            type: 'info',
            text: 'No airdrop available for this wallet.',
          });
          return null;
        }

        console.log('Proof data for wallet:', leafData);
        console.log('Amount:', leafData.amount);
        console.log('Proof array:', leafData.proof);

        // Convert MerkleProofData to AirdropProof format
        const airdropProof: AirdropProof = {
          address: walletAddress,
          total: leafData.amount,
          unlocked: leafData.amount,
          claimed: '0',
          detail: {},
          proofs: [
            {
              phase: 1, // Default phase is 1, adjust according to actual situation
              address: walletAddress,
              amount: leafData.amount,
              index: 0,
              proof: leafData.proof,
            },
          ],
        };

        return airdropProof;
      } catch (error) {
        console.error('Fetch proof error:', error);
        const errorMsg = error instanceof Error ? error.message : String(error);
        const truncatedMsg =
          errorMsg.length > 200 ? errorMsg.substring(0, 200) + '...' : errorMsg;
        setMessage({
          type: 'error',
          text: `Error fetching proof: ${truncatedMsg}`,
        });
        return null;
      }
    },
    [], // Empty dependency array since it doesn't depend on any external values
  );

  // Auto-fetch proof when wallet connects
  useEffect(() => {
    const loadProof = async () => {
      if (isConnected && address) {
        setIsFetchingProof(true);
        setProofData(null);
        setMessage(null);
        setIsAlreadyClaimed(false);
        setClaimedPhases([]);

        const proof = await fetchAirdropProof(address);

        if (proof) {
          setProofData(proof);

          // Check claim status for each phase
          if (proof.proofs && proof.proofs.length > 0) {
            const claimStatusPromises = proof.proofs.map(async (p) => {
              const claimed = await checkClaimed({
                phase: p.phase,
                ownerAddress: address,
                amount: BigInt(p.amount.toString()),
              });
              return { phase: p.phase, claimed: claimed || false };
            });

            const claimStatuses = await Promise.all(claimStatusPromises);
            const claimed = claimStatuses.filter((s) => s.claimed);
            const claimedPhaseNumbers = claimed.map((s) => s.phase);

            setClaimedPhases(claimedPhaseNumbers);

            const allClaimed = claimStatuses.every((s) => s.claimed);
            setIsAlreadyClaimed(allClaimed);

            if (allClaimed) {
              setMessage({
                type: 'info',
                text: 'All airdrops have already been claimed for this wallet.',
              });
            } else if (claimed.length > 0) {
              const totalAmount = proof.proofs
                .filter((p) => !claimedPhaseNumbers.includes(p.phase))
                .reduce((sum, p) => sum + BigInt(p.amount || '0'), 0n);

              setMessage({
                type: 'info',
                text: `Found ${proof.proofs.length - claimed.length} unclaimed airdrop phase(s) with total ${formatEther(BigInt(totalAmount))} tokens available to claim! (${claimed.length} phase(s) already claimed)`,
              });
            } else {
              const totalAmount = proof.proofs.reduce((sum, p) => {
                return sum + BigInt(p.amount || '0');
              }, 0n);

              setMessage({
                type: 'info',
                text: `Found ${proof.proofs.length} airdrop phase(s) with total ${formatEther(BigInt(totalAmount))} tokens available to claim!`,
              });
            }
          } else {
            setMessage({
              type: 'info',
              text: 'No airdrop available for this wallet.',
            });
          }
        }

        setIsFetchingProof(false);
      } else {
        // Reset when wallet disconnects
        setProofData(null);
        setMessage(null);
        setIsAlreadyClaimed(false);
        setClaimedPhases([]);
      }
    };

    loadProof();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isConnected, address, fetchAirdropProof]);
  // checkClaimed is intentionally excluded to prevent infinite loop
  // It's a stable function from useAirdropClaim hook

  const doClaim = async () => {
    if (!isConnected || !address) {
      setMessage({
        type: 'error',
        text: 'Please connect your wallet first.',
      });
      return;
    }

    if (!proofData || !proofData.proofs || proofData.proofs.length === 0) {
      setMessage({
        type: 'error',
        text: 'No airdrop available to claim.',
      });
      return;
    }

    setIsLoading(true);

    try {
      setMessage({
        type: 'info',
        text: `Claiming ${proofData.proofs.length} airdrop(s) on BSC...`,
      });

      // Claim on BSC - process each unclaimed phase
      const unclaimedProofs = proofData.proofs.filter(
        (p) => !claimedPhases.includes(p.phase),
      );

      for (const proof of unclaimedProofs) {
        if (!proof.proof) {
          console.error('Missing proof for phase', proof.phase);
          continue;
        }

        // amount is already in wei format from JSON, convert string to BigInt
        const amount = BigInt(proof.amount);
        const merkleProof = proof.proof as `0x${string}`[];

        const txHash = await claim({
          phase: proof.phase,
          amount,
          merkleProof,
        });

        console.log(`Claimed phase ${proof.phase}, tx hash:`, txHash);
      }

      setMessage({
        type: 'success',
        text: `Airdrop claimed successfully!`,
      });

      // Refresh proof data after successful claim
      setTimeout(async () => {
        const updatedProof = await fetchAirdropProof(address);
        if (updatedProof) {
          setProofData(updatedProof);
        }
      }, 2000);
    } catch (error) {
      console.error('Claim error:', error);
      const errorMsg = error instanceof Error ? error.message : String(error);
      const truncatedMsg =
        errorMsg.length > 200 ? errorMsg.substring(0, 200) + '...' : errorMsg;
      setMessage({
        type: 'error',
        text: `Error: ${truncatedMsg}`,
      });
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <>
      <Head>
        <title>Claim BSC Airdrop</title>
      </Head>
      <div className="relative flex flex-col items-center max-w-[100vw] p-4">
        <div className="flex flex-col items-center gap-6 mt-10 w-full max-w-2xl">
          <h1 className="text-3xl font-bold">BSC Airdrop</h1>

          {/* Wallet connection button */}
          <div className="flex gap-2">
            {isConnected ? (
              <button className="btn btn-primary" onClick={() => disconnect()}>
                Disconnect
              </button>
            ) : (
              <button
                className="btn btn-primary"
                onClick={() => setShowWalletModal(true)}
              >
                Connect Wallet
              </button>
            )}
          </div>

          {/* Wallet Selection Modal */}
          {showWalletModal && (
            <div className="modal modal-open">
              <div className="modal-box">
                <h3 className="font-bold text-lg mb-4">Connect Wallet</h3>
                <div className="flex flex-col gap-3">
                  {connectors.map((connector) => (
                    <button
                      key={connector.id}
                      className="btn btn-outline btn-lg justify-start gap-4"
                      onClick={() => handleConnect(connector)}
                    >
                      {/* Wallet Icon */}
                      <div className="w-8 h-8 flex items-center justify-center relative">
                        {connector.icon ? (
                          // eslint-disable-next-line @next/next/no-img-element
                          <img
                            src={connector.icon}
                            alt={connector.name}
                            className="w-8 h-8 object-contain"
                          />
                        ) : (
                          <svg
                            xmlns="http://www.w3.org/2000/svg"
                            fill="none"
                            viewBox="0 0 24 24"
                            strokeWidth={1.5}
                            stroke="currentColor"
                            className="w-8 h-8"
                          >
                            <path
                              strokeLinecap="round"
                              strokeLinejoin="round"
                              d="M21 12a2.25 2.25 0 00-2.25-2.25H15a3 3 0 11-6 0H5.25A2.25 2.25 0 003 12m18 0v6a2.25 2.25 0 01-2.25 2.25H5.25A2.25 2.25 0 013 18v-6m18 0V9M3 12V9m18 0a2.25 2.25 0 00-2.25-2.25H5.25A2.25 2.25 0 003 9m18 0V6a2.25 2.25 0 00-2.25-2.25H5.25A2.25 2.25 0 003 6v3"
                            />
                          </svg>
                        )}
                      </div>
                      {/* Wallet Name */}
                      <span className="flex-1 text-left">{connector.name}</span>
                    </button>
                  ))}
                </div>
                <div className="modal-action">
                  <button
                    className="btn"
                    onClick={() => setShowWalletModal(false)}
                  >
                    Close
                  </button>
                </div>
              </div>
              <div
                className="modal-backdrop"
                onClick={() => setShowWalletModal(false)}
              />
            </div>
          )}

          {/* display messages */}
          {message && (
            <div
              className={`alert w-full ${
                message.type === 'success'
                  ? 'alert-success'
                  : message.type === 'error'
                    ? 'alert-error'
                    : 'alert-info'
              }`}
            >
              <div className="flex items-center gap-2 col-span-full w-full">
                {message.type === 'success' && (
                  <svg
                    xmlns="http://www.w3.org/2000/svg"
                    className="stroke-current shrink-0 h-6 w-6"
                    fill="none"
                    viewBox="0 0 24 24"
                  >
                    <path
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      strokeWidth="2"
                      d="M9 12l2 2 4-4m6 2a9 9 0 11-18 0 9 9 0 0118 0z"
                    />
                  </svg>
                )}
                {message.type === 'error' && (
                  <svg
                    xmlns="http://www.w3.org/2000/svg"
                    className="stroke-current shrink-0 h-6 w-6"
                    fill="none"
                    viewBox="0 0 24 24"
                  >
                    <path
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      strokeWidth="2"
                      d="M10 14l2-2m0 0l2-2m-2 2l-2-2m2 2l2 2m7-2a9 9 0 11-18 0 9 9 0 0118 0z"
                    />
                  </svg>
                )}
                <span className="break-all">{message.text}</span>
                <button
                  className="btn btn-sm btn-ghost ml-auto"
                  onClick={() => setMessage(null)}
                >
                  ✕
                </button>
              </div>
            </div>
          )}

          {/* Connected wallet information */}
          {isConnected && address && (
            <div className="mt-4 p-4 bg-base-200 rounded-lg w-full">
              <p className="text-sm text-gray-600 mb-2">
                Connected Wallet Address:
              </p>
              <p className="font-mono text-sm break-all mb-4">{address}</p>

              {isFetchingProof ? (
                <div className="flex items-center justify-center gap-2 py-4">
                  <span className="loading loading-spinner loading-md"></span>
                  <span>Loading airdrop information...</span>
                </div>
              ) : proofData &&
                proofData.proofs &&
                proofData.proofs.length > 0 ? (
                <div className="space-y-4">
                  <div className="stats stats-vertical lg:stats-horizontal shadow w-full">
                    <div className="stat">
                      <div className="stat-title">Total Claimable</div>
                      <div className="stat-value text-primary">
                        {formatEther(
                          BigInt(
                            proofData.proofs
                              .filter((p) => !claimedPhases.includes(p.phase))
                              .reduce(
                                (sum, p) => sum + Number(p.amount || 0),
                                0,
                              ),
                          ),
                        )}
                      </div>
                      <div className="stat-desc">Tokens</div>
                    </div>

                    <div className="stat">
                      <div className="stat-title">Airdrop Phases</div>
                      <div className="stat-value">
                        {
                          proofData.proofs.filter(
                            (p) => !claimedPhases.includes(p.phase),
                          ).length
                        }
                        {claimedPhases.length > 0 && (
                          <span className="text-sm ml-2">
                            / {proofData.proofs.length}
                          </span>
                        )}
                      </div>
                      <div className="stat-desc">
                        {claimedPhases.length > 0
                          ? `${claimedPhases.length} already claimed`
                          : 'Available to claim'}
                      </div>
                    </div>
                  </div>

                  <button
                    className="btn btn-primary w-full"
                    onClick={doClaim}
                    disabled={isLoading || isAlreadyClaimed}
                  >
                    {isLoading ? (
                      <>
                        <span className="loading loading-spinner"></span>
                        Processing...
                      </>
                    ) : isAlreadyClaimed ? (
                      'Already Claimed'
                    ) : (
                      'Claim Airdrop'
                    )}
                  </button>
                </div>
              ) : (
                <div className="text-center py-4 text-gray-500">
                  No airdrop available for this wallet
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </>
  );
};

export default Home;

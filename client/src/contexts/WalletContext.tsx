import React, { createContext, useContext, useState, useCallback, useEffect, useMemo, useRef } from 'react';
import { createWalletClient, custom, type WalletClient } from 'viem';
import { baseSepolia } from 'viem/chains';
import type { Hex } from 'viem';

interface WalletContextType {
  isConnected: boolean;
  address: Hex | null;
  walletClient: WalletClient | null;
  error: string | null;
  isConnecting: boolean;
  connectWallet: () => Promise<void>;
  disconnectWallet: () => void;
}

const WalletContext = createContext<WalletContextType | undefined>(undefined);

export function WalletProvider({ children }: { children: React.ReactNode }) {
  const [isConnected, setIsConnected] = useState(false);
  const [address, setAddress] = useState<Hex | null>(null);
  const [walletClient, setWalletClient] = useState<WalletClient | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [isConnecting, setIsConnecting] = useState(false);

  // Use ref to track manual disconnect state to avoid closure issues
  // Initialize from localStorage to persist across page refreshes
  const manuallyDisconnectedRef = useRef(
    localStorage.getItem('walletManuallyDisconnected') === 'true'
  );

  // Check if wallet is already connected on mount (only once)
  useEffect(() => {
    const checkConnection = async () => {
      if (typeof window.ethereum !== 'undefined' && !manuallyDisconnectedRef.current) {
        try {
          const accounts = await window.ethereum.request({
            method: 'eth_accounts'
          }) as string[];

          if (accounts.length > 0) {
            console.log('🔍 Found existing wallet connection:', accounts[0]);
            const client = createWalletClient({
              account: accounts[0] as Hex,
              chain: baseSepolia,
              transport: custom(window.ethereum)
            });

            setWalletClient(client);
            setAddress(accounts[0] as Hex);
            setIsConnected(true);
          }
        } catch (err) {
          console.error('Failed to check wallet connection:', err);
        }
      }
    };

    checkConnection();
  }, []); // Empty dependency array - only run once on mount

  const connectWallet = useCallback(async () => {
    setError(null);
    setIsConnecting(true);
    manuallyDisconnectedRef.current = false; // Reset manual disconnect flag
    localStorage.removeItem('walletManuallyDisconnected'); // Clear from localStorage

    try {
      if (typeof window.ethereum === 'undefined') {
        throw new Error('Please install MetaMask or another Ethereum wallet');
      }

      // Request account access
      const accounts = await window.ethereum.request({ 
        method: 'eth_requestAccounts' 
      }) as string[];
      
      if (accounts.length === 0) {
        throw new Error('No accounts found');
      }

      // Check if on correct network (Base Sepolia)
      const chainId = await window.ethereum.request({ 
        method: 'eth_chainId' 
      }) as string;
      
      const baseSepoliaChainIdHex = '0x14a34'; // 84532 in hex
      
      if (chainId !== baseSepoliaChainIdHex) {
        try {
          await window.ethereum.request({
            method: 'wallet_switchEthereumChain',
            params: [{ chainId: baseSepoliaChainIdHex }],
          });
        } catch (switchError: any) {
          // This error code indicates that the chain has not been added to browser wallet
          if (switchError.code === 4902) {
            await window.ethereum.request({
              method: 'wallet_addEthereumChain',
              params: [{
                chainId: baseSepoliaChainIdHex,
                chainName: 'Base Sepolia',
                nativeCurrency: {
                  name: 'Ethereum',
                  symbol: 'ETH',
                  decimals: 18,
                },
                rpcUrls: ['https://sepolia.base.org'],
                blockExplorerUrls: ['https://sepolia.basescan.org'],
              }],
            });
          } else {
            throw switchError;
          }
        }
      }

      // Create viem wallet client
      const client = createWalletClient({
        account: accounts[0] as Hex,
        chain: baseSepolia,
        transport: custom(window.ethereum)
      });

      setWalletClient(client);
      setAddress(accounts[0] as Hex);
      setIsConnected(true);
    } catch (err: any) {
      setError(err.message || 'Failed to connect wallet');
      console.error('Wallet connection error:', err);
    } finally {
      setIsConnecting(false);
    }
  }, []);

  const disconnectWallet = useCallback(() => {
    console.log('🔌 Manually disconnecting wallet');
    manuallyDisconnectedRef.current = true;
    localStorage.setItem('walletManuallyDisconnected', 'true'); // Persist to localStorage
    setWalletClient(null);
    setAddress(null);
    setIsConnected(false);
    setError(null);
  }, []);

  // Listen for account and chain changes
  useEffect(() => {
    if (!window.ethereum || typeof window.ethereum === 'undefined') {
      return;
    }

    console.log('🔧 Setting up wallet event listeners');

    const handleAccountsChanged = (accounts: string[]) => {
      console.log('👛 Accounts changed event fired:', accounts);

      // Check if user manually disconnected - if so, ignore this event
      if (manuallyDisconnectedRef.current) {
        console.log('👛 Ignoring account change - user manually disconnected');
        return;
      }

      if (accounts.length === 0) {
        // User disconnected wallet from extension
        console.log('👛 Wallet disconnected from extension');
        setWalletClient(null);
        setAddress(null);
        setIsConnected(false);
      } else {
        // Only update if address actually changed
        const newAddress = accounts[0] as Hex;
        setAddress(prevAddress => {
          if (prevAddress === newAddress) {
            console.log('👛 Address unchanged, skipping wallet client update');
            return prevAddress;
          }

          console.log('👛 Address changed, creating new wallet client');
          const client = createWalletClient({
            account: newAddress,
            chain: baseSepolia,
            transport: custom(window.ethereum as any)
          });

          setWalletClient(client);
          setIsConnected(true);
          return newAddress;
        });
      }
    };

    const handleChainChanged = (chainId: string) => {
      console.log('⛓️ Chain changed event fired! ChainId:', chainId);
      const baseSepoliaChainIdHex = '0x14a34';
      if (chainId === baseSepoliaChainIdHex) {
        console.log('✅ Correct network (Base Sepolia)');
      } else {
        console.warn('⚠️ Wrong network! Please switch to Base Sepolia');
      }
      // Note: We don't reload or update state here to prevent infinite loops
    };

    window.ethereum.on('accountsChanged', handleAccountsChanged);
    window.ethereum.on('chainChanged', handleChainChanged);

    return () => {
      console.log('🧹 Cleaning up wallet event listeners');
      if (window.ethereum) {
        window.ethereum.removeListener('accountsChanged', handleAccountsChanged);
        window.ethereum.removeListener('chainChanged', handleChainChanged);
      }
    };
  }, []);

  const value: WalletContextType = useMemo(() => ({
    isConnected,
    address,
    walletClient,
    error,
    isConnecting,
    connectWallet,
    disconnectWallet,
  }), [isConnected, address, walletClient, error, isConnecting, connectWallet, disconnectWallet]);

  return (
    <WalletContext.Provider value={value}>
      {children}
    </WalletContext.Provider>
  );
}

export function useWallet() {
  const context = useContext(WalletContext);
  if (context === undefined) {
    throw new Error('useWallet must be used within a WalletProvider');
  }
  return context;
} 
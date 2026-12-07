import { createPublicClient, http } from 'viem';
import { sepolia } from 'viem/chains';
import { normalize } from 'viem/ens';

let cachedClient = null;

function getClient() {
  if (!cachedClient) {
    const rpcUrl = process.env.SEPOLIA_RPC_URL?.trim();
    cachedClient = createPublicClient({
      chain: { ...sepolia, contracts: { ...sepolia.contracts, ensUniversalResolver: { address: '0x24e1d8e068620b647ca097f961a61055f4f42d72' } } },
      transport: http(rpcUrl || undefined, { timeout: 8_000, retryCount: 1 }),
    });
  }
  return cachedClient;
}

export async function resolveAgentFromENS(ensName) {
  const rawName = String(ensName || '').trim().toLowerCase();

  try {
    const name = normalize(rawName);
    const client = getClient();

    // A lookup that throws (RPC down, rate limit, timeout) is recorded here instead of
    // being silently treated as "record not set".
    const failures = [];
    const read = (key) =>
      client.getEnsText({ name, key }).catch((e) => {
        failures.push(`${key}: ${e.shortMessage || e.message}`);
        return null;
      });

    const [context, endpoint, avatar] = await Promise.all([
      read('agent-context'),
      read('agent-endpoint[a2a]'),
      read('avatar'),
    ]);

    return {
      ensName: name,
      context: context || null,
      endpoint: endpoint || null,
      avatar: avatar || null,
      explorerUrl: `https://sepolia.app.ens.domains/${name}`,
      resolvedAt: new Date().toISOString(),
      error: failures.length ? `Lookup failed: ${failures.join('; ')}` : null,
    };
  } catch (err) {
    return {
      ensName: rawName,
      context: null,
      endpoint: null,
      avatar: null,
      explorerUrl: `https://sepolia.app.ens.domains/${rawName}`,
      resolvedAt: new Date().toISOString(),
      error: `Invalid ENS name or resolution error: ${err.message}`,
    };
  }
}
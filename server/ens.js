import { createPublicClient, http } from 'viem';
import { sepolia } from 'viem/chains';
import { normalize } from 'viem/ens';

const client = createPublicClient({
  chain: sepolia,
  transport: http(process.env.SEPOLIA_RPC_URL),
});

export async function resolveAgentFromENS(ensName) {
  const rawName = String(ensName || '').trim().toLowerCase();

  try {
    const name = normalize(rawName);

    const [context, endpoint, avatar] = await Promise.all([
      client.getEnsText({ name, key: 'agent-context' }).catch(() => null),
      client.getEnsText({ name, key: 'agent-endpoint[a2a]' }).catch(() => null),
      client.getEnsText({ name, key: 'avatar' }).catch(() => null),
    ]);

    return {
      ensName: name,
      context: context || null,
      endpoint: endpoint || null,
      avatar: avatar || null,
      explorerUrl: `https://sepolia.app.ens.domains/${name}`,
      resolvedAt: new Date().toISOString(),
      error: null,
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
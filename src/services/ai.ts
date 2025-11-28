export async function summarizeTransactions(
  txs: string[],
  apiKey?: string,
): Promise<string> {
  if (!apiKey) {
    return `LLM_API_KEY missing; stub summary for ${txs.length} txs: ${txs.join(", ")}`;
  }

  // Wire your provider SDK here (e.g., OpenAI, Anthropic). Keep calls deterministic and
  // validate outputs before returning to clients.
  return `LLM integration placeholder for ${txs.length} txs`;
}

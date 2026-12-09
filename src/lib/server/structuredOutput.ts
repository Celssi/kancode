/** Pull a JSON value from model text (raw JSON, fenced block, or embedded object). */
export function extractJsonFromText(text: string): unknown {
  const trimmed = text.trim();
  const fenced = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const candidate = fenced ? fenced[1]!.trim() : trimmed;
  try {
    return JSON.parse(candidate);
  } catch {
    const start = candidate.indexOf('{');
    const end = candidate.lastIndexOf('}');
    if (start === -1 || end <= start) {
      throw new Error('Malli ei palauttanut JSONia.');
    }
    try {
      return JSON.parse(candidate.slice(start, end + 1));
    } catch {
      throw new Error('Malli ei palauttanut kelvollista JSONia.');
    }
  }
}

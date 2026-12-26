/**
 * Tiny extractive summariser used by Leo when Reader view has text.
 * No model, no network: sentence scoring over term frequency.
 */
export function summarizeText(input: string, maxSentences = 5): string {
  const text = input.replace(/\s+/g, ' ').trim();
  if (!text) return '';
  const sentences = text
    .split(/(?<=[.!?])\s+/)
    .map((sentence) => sentence.trim())
    .filter((sentence) => sentence.length > 40 && sentence.length < 400);
  if (sentences.length <= maxSentences) return sentences.join(' ');

  const stopWords = new Set(
    'the a an and or but if then than that this these those is are was were be been being of to in on for with as by at from it its into about over after before under while you your we our they their he she his her not no do does did can could will would should may might have has had'.split(
      ' '
    )
  );
  const frequency = new Map<string, number>();
  text
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .split(/\s+/)
    .filter((word) => word.length > 3 && !stopWords.has(word))
    .forEach((word) => frequency.set(word, (frequency.get(word) ?? 0) + 1));

  const scored = sentences.map((sentence, index) => {
    const words = sentence
      .toLowerCase()
      .replace(/[^a-z0-9\s]/g, ' ')
      .split(/\s+/)
      .filter((word) => word.length > 3 && !stopWords.has(word));
    const score =
      words.reduce((total, word) => total + (frequency.get(word) ?? 0), 0) / Math.sqrt(words.length + 1);
    const positionBonus = index < 3 ? 1.35 - index * 0.1 : 1;
    return { sentence, index, score: score * positionBonus };
  });

  return scored
    .sort((a, b) => b.score - a.score)
    .slice(0, maxSentences)
    .sort((a, b) => a.index - b.index)
    .map((item) => item.sentence)
    .join(' ');
}

export function stripMarkdown(input: string): string {
  return input
    .replace(/!\[[^\]]*]\([^)]*\)/g, '')
    .replace(/\[([^\]]+)]\(([^)]+)\)/g, '$1')
    .replace(/^#{1,6}\s*/gm, '')
    .replace(/[*_~`>]+/g, '')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

export function estimateReadMinutes(text: string): number {
  const words = text.trim().split(/\s+/).filter(Boolean).length;
  return Math.max(1, Math.round(words / 220));
}

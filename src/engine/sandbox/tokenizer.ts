import type { KbDoc } from '../types';

const LATIN_TOKEN_REGEX = /[a-z0-9_]+/g;
const CJK_RUN_REGEX = /[\u4e00-\u9fff]+/g;
const SINGLE_CJK_CHAR_REGEX = /^[\u4e00-\u9fff]$/;

/**
 * Extracts lowercase Latin/alphanumeric tokens and CJK overlapping bigrams.
 * Single CJK unigrams are emitted only for length-1 runs so multi-char queries
 * do not falsely match unrelated docs that merely share a common stop character.
 */
export function tokenize(text: string): string[] {
  if (!text) return [];
  const lower = text.toLowerCase();
  const tokens: string[] = [];

  const latinMatches = lower.match(LATIN_TOKEN_REGEX);
  if (latinMatches) {
    for (const token of latinMatches) {
      tokens.push(token);
    }
  }

  const cjkRuns = lower.match(CJK_RUN_REGEX);
  if (cjkRuns) {
    for (const run of cjkRuns) {
      if (run.length === 1) {
        tokens.push(run);
        continue;
      }
      for (let i = 0; i < run.length - 1; i += 1) {
        tokens.push(run.slice(i, i + 2));
      }
    }
  }

  return tokens;
}

function tokenizeCjkChars(text: string): string[] {
  const runs = text.match(CJK_RUN_REGEX);
  if (!runs) return [];
  const chars: string[] = [];
  for (const run of runs) {
    for (let i = 0; i < run.length; i += 1) {
      chars.push(run[i]);
    }
  }
  return chars;
}

const BM25_K1 = 1.2;
const BM25_B = 0.75;

function rankWithBm25(
  docs: KbDoc[],
  queryTerms: string[],
  limit: number,
  tokenizeDoc: (text: string) => string[],
): KbDoc[] {
  const docCount = docs.length;
  const termFreqs: Array<Map<string, number>> = [];
  const docLengths: number[] = [];
  const docFreq = new Map<string, number>();

  let totalLength = 0;
  for (const kbDoc of docs) {
    const tokens = tokenizeDoc(`${kbDoc.title} ${kbDoc.content}`);
    const freqMap = new Map<string, number>();
    for (const token of tokens) {
      freqMap.set(token, (freqMap.get(token) ?? 0) + 1);
    }
    termFreqs.push(freqMap);
    docLengths.push(tokens.length);
    totalLength += tokens.length;

    for (const term of freqMap.keys()) {
      docFreq.set(term, (docFreq.get(term) ?? 0) + 1);
    }
  }

  const avgDocLength = totalLength / docCount;
  if (avgDocLength <= 0) {
    return [];
  }

  const scored: Array<{ kbDoc: KbDoc; score: number; index: number }> = [];
  for (let i = 0; i < docCount; i += 1) {
    const freqMap = termFreqs[i];
    const lenNorm = 1 - BM25_B + BM25_B * (docLengths[i] / avgDocLength);
    let score = 0;

    for (const term of queryTerms) {
      const tf = freqMap.get(term) ?? 0;
      if (tf === 0) continue;
      const df = docFreq.get(term) ?? 0;
      // Lucene non-negative BM25 IDF prevents negative scores on tiny 1-2 doc KBs.
      const idf = Math.log(1 + (docCount - df + 0.5) / (df + 0.5));
      score += idf * ((tf * (BM25_K1 + 1)) / (tf + BM25_K1 * lenNorm));
    }

    if (score > 0) {
      scored.push({ kbDoc: docs[i], score, index: i });
    }
  }

  scored.sort((a, b) => (b.score !== a.score ? b.score - a.score : a.index - b.index));
  return scored.slice(0, limit).map((entry) => entry.kbDoc);
}

/**
 * Ranks knowledge-base entries with BM25 (k1 = 1.2, b = 0.75) over title and content.
 * Returns only entries with strictly positive score, or [] on empty/unmatched queries.
 * Falls back to CJK unigrams only when a single-character CJK query yields zero bigram hits.
 */
export function searchKbDocs(docs: KbDoc[], query: string, topK = 3): KbDoc[] {
  const limit = Math.floor(topK);
  if (docs.length === 0 || !Number.isFinite(limit) || limit <= 0 || query.trim() === '') {
    return [];
  }

  const queryTerms = Array.from(new Set(tokenize(query)));
  if (queryTerms.length === 0) {
    return [];
  }

  const results = rankWithBm25(docs, queryTerms, limit, tokenize);
  if (results.length > 0) {
    return results;
  }

  if (queryTerms.length === 1 && SINGLE_CJK_CHAR_REGEX.test(queryTerms[0])) {
    return rankWithBm25(docs, queryTerms, limit, tokenizeCjkChars);
  }

  return [];
}

import { BraveSearch } from 'brave-search';

const BRAVE_API_KEY = process.env.BRAVE_SEARCH_API_KEY;

export interface SearchResult {
  title: string;
  url: string;
  description: string;
}

export interface ResearchData {
  query: string;
  results: SearchResult[];
  summary: string;
}

let braveClient: BraveSearch | null = null;

function getBraveClient(): BraveSearch {
  if (!BRAVE_API_KEY) {
    throw new Error('BRAVE_SEARCH_API_KEY not configured');
  }
  if (!braveClient) {
    braveClient = new BraveSearch(BRAVE_API_KEY);
  }
  return braveClient;
}

export async function performResearch(query: string): Promise<ResearchData | null> {
  try {
    if (!BRAVE_API_KEY) {
      console.warn('[Brave Search] API key not configured - skipping research');
      return null;
    }

    const client = getBraveClient();
    
    console.log(`[Brave Search] Researching: "${query}"`);
    
    const searchResults = await client.webSearch(query, {
      count: 5,
      safesearch: 'moderate' as any,
      search_lang: 'en',
      country: 'US'
    });

    if (!searchResults || !searchResults.web?.results) {
      console.log('[Brave Search] No results found');
      return null;
    }

    const results: SearchResult[] = searchResults.web.results
      .slice(0, 5)
      .map((result: any) => ({
        title: result.title || 'Untitled',
        url: result.url || '',
        description: result.description || ''
      }));

    const summary = results
      .map((r, i) => `${i + 1}. ${r.title}\n   ${r.description}\n   Source: ${r.url}`)
      .join('\n\n');

    console.log(`[Brave Search] Successfully found ${results.length} results`);

    return {
      query,
      results,
      summary
    };
  } catch (error: any) {
    console.warn('[Brave Search] Failed to perform research:', error.message || error);
    console.warn('[Brave Search] Continuing without research data');
    return null;
  }
}

export function shouldPerformResearch(userPrompt: string): boolean {
  const researchKeywords = [
    'best practice',
    'best way',
    'how to',
    'tutorial',
    'guide',
    'recommend',
    'what is the best',
    'which is better',
    'compare',
    'vs',
    'difference between',
    'learn',
    'example',
    'implement',
    'integration',
    'setup'
  ];

  const lowerPrompt = userPrompt.toLowerCase();
  return researchKeywords.some(keyword => lowerPrompt.includes(keyword));
}

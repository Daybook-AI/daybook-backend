const CONTRACTION_MAP: Record<string, string> = {
    "i'm": "i am", "i've": "i have", "i'll": "i will", "i'd": "i would",
    "you're": "you are", "you've": "you have", "you'll": "you will", "you'd": "you would",
    "he's": "he is", "she's": "she is", "it's": "it is", "we're": "we are", "they're": "they are",
    "can't": "can not", "won't": "will not", "shan't": "shall not",
    "don't": "do not", "doesn't": "does not", "didn't": "did not",
    "isn't": "is not", "aren't": "are not", "wasn't": "was not", "weren't": "were not",
    "haven't": "have not", "hasn't": "has not", "hadn't": "had not",
    "wouldn't": "would not", "shouldn't": "should not", "couldn't": "could not",
    "mustn't": "must not", "mightn't": "might not",
    "what's": "what is", "who's": "who is", "where's": "where is", "when's": "when is", "why's": "why is", "how's": "how is",
    "that's": "that is", "there's": "there is", "here's": "here is",
};

const CONTRACTION_REGEX = new RegExp(`\\b(${Object.keys(CONTRACTION_MAP).join('|')})\\b`, 'g');

const KEEP_SHORT = new Set([
    'not', 'no', 'me', 'my', 'i', 'go', 'get', 'can', 'will', 'just',
    'too', 'if', 'who', 'what', 'why', 'how', 'when', 'where', 'which',
    'yes', 'ok', 'okay', 'hey', 'hi', 'oh', 'ah', 'uh', 'um',
    'am', 'is', 'be', 'do', 'we', 'us', 'our', 'you', 'your',  // Added pronouns
]);

const STOP_WORDS = new Set([
    'a', 'an', 'the',
    'in', 'on', 'at', 'to', 'for', 'of', 'with', 'by', 'from', 'up', 'down', 'out', 'off', 'over', 'under',
    'and', 'or', 'but', 'nor', 'yet', 'so',
    'is', 'are', 'was', 'were', 'be', 'been', 'being', 'am',
    'has', 'have', 'had', 'do', 'does', 'did',
    'he', 'him', 'his', 'she', 'her', 'hers', 'it', 'its', 'they', 'them', 'their',
    'that', 'this', 'these', 'those', 'there', 'here', 'where', 'when', 'why', 'how',
    'all', 'any', 'each', 'few', 'more', 'most', 'other', 'some', 'such',
    'only', 'own', 'same', 'than', 'then',
]);

export function normalizeForCache(message: string): string {
    let normalized = message
        .toLowerCase()
        .trim()
        // Expand contractions first
        .replace(CONTRACTION_REGEX, (match) => CONTRACTION_MAP[match])
        // Strip trailing punctuation
        .replace(/[?.!,;:]+$/, '')
        // Collapse whitespace
        .replace(/\s+/g, ' ');

    const words = normalized.split(' ').filter(word => {
        if (!word) return false;
        if (KEEP_SHORT.has(word)) return true;
        if (word.length < 3) return false;
        if (STOP_WORDS.has(word)) return false;
        return true;
    });

    // Join and hard limit at word boundary
    const joined = words.join(' ');
    if (joined.length <= 200) return joined;

    // Truncate at last space before 200
    return joined.slice(0, 200).replace(/\s+\S*$/, '');
}

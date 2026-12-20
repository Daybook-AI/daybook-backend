export function extractTextFromJournal(journalContent: any): string {
    if (!journalContent || journalContent.type !== 'doc') {
        return '';
    }

    const texts: string[] = [];

    function traverse(nodes: any[]) {
        for (const node of nodes) {
            // Text node - has actual text content
            if (node.text) {
                texts.push(node.text);
            }

            // Recursively process children
            if (node.content && Array.isArray(node.content) && node.content.length > 0) {
                traverse(node.content);
            }
        }
    }

    traverse(journalContent.content || []);

    // Join with newlines for readability
    return texts.join('\n').trim();
}

export function extractJournalAnalysisText(content: unknown): string {
    const visited = new Set<object>();
    const texts: string[] = [];
    const walk = (value: unknown): void => {
        if (!value || typeof value !== 'object' || visited.has(value)) return;
        visited.add(value);
        const node = value as Record<string, unknown>;
        if (typeof node.text === 'string') texts.push(node.text);
        if (Array.isArray(node.content)) {
            for (const child of node.content) {
                if (!Array.isArray(child)) walk(child);
            }
        }
    };
    walk(content);
    return texts.join(' ').trim();
}

export function extractStructuredText(journalContent: any): string {
    if (!journalContent || journalContent.type !== 'doc') {
        return '';
    }

    const lines: string[] = [];

    function traverse(nodes: any[], depth = 0) {
        for (const node of nodes) {
            const indent = '  '.repeat(depth);

            switch (node.type) {
                case 'heading':
                    const level = node.attrs?.level || 1;
                    const headingText = extractTextFromNodes(node.content);
                    lines.push(`${indent}${'#'.repeat(level)} ${headingText}`);
                    break;

                case 'paragraph':
                    const paraText = extractTextFromNodes(node.content);
                    if (paraText.trim()) {
                        lines.push(`${indent}${paraText}`);
                    }
                    break;

                case 'bulletList':
                case 'orderedList':
                    traverse(node.content, depth + 1);
                    break;

                case 'listItem':
                    const itemText = extractTextFromNodes(node.content);
                    lines.push(`${indent}- ${itemText}`);
                    break;

                case 'blockquote':
                    lines.push(`${indent}> ${extractTextFromNodes(node.content)}`);
                    break;

                case 'codeBlock':
                    lines.push(`${indent}\`\`\`\n${extractTextFromNodes(node.content)}\n${indent}\`\`\``);
                    break;

                default:
                    // Recurse for unknown types
                    if (node.content?.length) {
                        traverse(node.content, depth);
                    }
            }
        }
    }

    function extractTextFromNodes(nodes: any[]): string {
        return nodes
            .filter(n => n.text)
            .map(n => n.text)
            .join('');
    }

    traverse(journalContent.content || []);
    return lines.join('\n').trim();
}

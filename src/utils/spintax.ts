import type { Lead } from '../types/index.ts';

export function resolveSpintax(template: string): string {
  let result = template;
  const regex = /\{([^{}]+)\}/g;
  while (regex.test(result)) {
    result = result.replace(regex, (_, options: string) => {
      const choices = options.split('|');
      return choices[Math.floor(Math.random() * choices.length)] ?? '';
    });
  }
  return result;
}

export function renderTemplateForLead(template: string, lead: Partial<Lead>): string {
  const firstWord = (lead.businessName || 'there').split(/\s+/)[0] || 'there';
  const replacements: Record<string, string> = {
    '{{firstName}}': firstWord,
    '{{first_name}}': firstWord,
    '{{businessName}}': lead.businessName || 'your business',
    '{{business_name}}': lead.businessName || 'your business',
    '{{category}}': lead.category || 'local service',
    '{{city}}': lead.city || 'your area',
    '{{state}}': lead.state || '',
    '{{rating}}': lead.rating ? lead.rating.toFixed(1) : '5.0',
    '{{reviews}}': String(lead.reviewCount ?? 0),
    '{{reviewHighlight}}': lead.reviewHighlight || 'your customer reviews',
    '{{review_highlight}}': lead.reviewHighlight || 'your customer reviews',
    '{{website}}': lead.websiteClean || 'No Website Listed',
  };

  let output = template;
  for (const [token, val] of Object.entries(replacements)) {
    output = output.split(token).join(val);
  }
  return resolveSpintax(output);
}

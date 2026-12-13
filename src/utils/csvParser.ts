import Papa from 'papaparse';
import type { AutoTagRule, Lead } from '../types/index.ts';

export interface CsvImportOptions {
  autoTag: boolean;
  excludeClosed: boolean;
  deduplicate: boolean;
  excludePreviouslyContacted: boolean;
  existingContactedSet: Set<string>;
  existingPlaceIdsSet: Set<string>;
  customAutoTagRules?: AutoTagRule[];
}

export interface ParsedCsvSummary {
  totalRows: number;
  eligibleLeads: Array<Omit<Lead, 'id' | 'ownerId' | 'listId' | 'createdAt' | 'updatedAt'>>;
  noWebsiteCount: number;
  openCount: number;
  closedCount: number;
  statusUnknownCount: number;
  hasEmailCount: number;
  hasPhoneCount: number;
  excludedClosed: number;
  excludedDuplicates: number;
  excludedPreviouslyContacted: number;
  detectedColumns: string[];
}

function createFieldReader(detectedColumns: string[]) {
  const lowerToOriginal = new Map<string, string>();
  for (const col of detectedColumns) {
    const lower = col.trim().toLowerCase();
    if (!lowerToOriginal.has(lower)) {
      lowerToOriginal.set(lower, col);
    }
  }

  return function readField(row: Record<string, unknown>, candidates: string[]): string {
    for (const cand of candidates) {
      const direct = row[cand];
      if (direct !== undefined && direct !== null && String(direct).trim() !== '') {
        return String(direct).trim();
      }
      const mapped = lowerToOriginal.get(cand.toLowerCase());
      if (mapped !== undefined) {
        const val = row[mapped];
        if (val !== undefined && val !== null) {
          const str = String(val).trim();
          if (str !== '') return str;
        }
      }
    }
    return '';
  };
}

export function normalizePhoneE164(rawStandard: string, rawPhone: string): string {
  const input = rawStandard || rawPhone;
  if (!input) return '';
  const trimmed = input.trim();
  const digits = trimmed.replace(/\D/g, '');
  if (digits.length < 7) return '';
  if (trimmed.startsWith('+')) {
    return `+${digits}`;
  }
  if (digits.length === 10) {
    return `+1${digits}`;
  }
  if (digits.length === 11 && digits.startsWith('1')) {
    return `+${digits}`;
  }
  return `+${digits}`;
}

function cleanWebsiteUrl(rawClean: string, rawWebsite: string): string {
  const val = (rawClean || rawWebsite || '').trim();
  if (!val || val.toLowerCase() === 'null' || val.toLowerCase() === 'n/a' || val === '-') {
    return '';
  }
  return val.slice(0, 512);
}

export function parseGoogleMapsCsv(
  file: File,
  options: CsvImportOptions
): Promise<ParsedCsvSummary> {
  return new Promise((resolve, reject) => {
    Papa.parse<Record<string, unknown>>(file, {
      header: true,
      skipEmptyLines: true,
      complete: (results) => {
        const rows = results.data || [];
        const detectedColumns = results.meta?.fields || [];
        const getField = createFieldReader(detectedColumns);

        const seenKeys = new Set<string>();
        const eligibleLeads: ParsedCsvSummary['eligibleLeads'] = [];

        let noWebsiteCount = 0;
        let openCount = 0;
        let closedCount = 0;
        let statusUnknownCount = 0;
        let hasEmailCount = 0;
        let hasPhoneCount = 0;
        let excludedClosed = 0;
        let excludedDuplicates = 0;
        let excludedPreviouslyContacted = 0;

        for (const row of rows) {
          const businessName = getField(row, ['Name', 'Business Name', 'Title', 'Company']) || 'Unnamed Business';
          const googlePlaceId = getField(row, ['Google Place ID', 'Place ID', 'place_id']);
          const keywordSource = getField(row, ['Keyword', 'Search Query', 'Niche']);
          const category = getField(row, ['Category', 'Type', 'Primary Category']);
          const rawStatus = getField(row, ['Status', 'Business Status']);
          const statusLower = rawStatus.toLowerCase();
          const businessStatus =
            statusLower.includes('closed')
              ? 'Closed'
              : statusLower.includes('open') || statusLower.includes('operational')
                ? 'Open'
                : 'Status Unknown';

          if (businessStatus === 'Open') openCount++;
          else if (businessStatus === 'Closed') closedCount++;
          else statusUnknownCount++;

          const yearsInBusiness = getField(row, ['Years', 'Years in Business']);
          const ratingNum = Math.min(5, Math.max(0, parseFloat(getField(row, ['Rating', 'Stars'])) || 0));
          const reviewCountNum = Math.max(0, parseInt(getField(row, ['Reviews', 'Review Count']), 10) || 0);
          const reviewHighlight = getField(row, ['Highlight', 'Review Highlight']).slice(0, 2000);
          const serviceHighlights = getField(row, ['Service Highlights', 'Services']).slice(0, 1000);

          const phoneE164 = normalizePhoneE164(
            getField(row, ['Phone Standard Format', 'Phone E164']),
            getField(row, ['Phone', 'Phone Tracking', 'Mobile'])
          );
          const emailPrimary = getField(row, ['Email 1', 'Email', 'Primary Email']).toLowerCase().slice(0, 256);
          const emailSecondary = getField(row, ['Email 2', 'Secondary Email']).toLowerCase().slice(0, 256);
          const websiteClean = cleanWebsiteUrl(
            getField(row, ['Clean Website URL', 'Clean URL']),
            getField(row, ['Website', 'URL', 'Domain'])
          );

          const completeAddress = getField(row, ['Complete Address', 'Full Address', 'Street Address', 'Location']).slice(0, 512);
          const city = getField(row, ['City', 'Town']).slice(0, 128);
          const state = getField(row, ['State', 'Province', 'Region']).slice(0, 128);
          const country = getField(row, ['Country']).slice(0, 128);
          const googleMapsUrl = getField(row, ['Google Maps URL', 'Profile Page Url', 'Map URL']).slice(0, 1024);

          if (!websiteClean) noWebsiteCount++;
          if (emailPrimary || emailSecondary) hasEmailCount++;
          if (phoneE164) hasPhoneCount++;

          if (options.excludeClosed && businessStatus === 'Closed') {
            excludedClosed++;
            continue;
          }

          // Deduplicate within import and existing workspace place IDs
          const dedupeTokens = [
            googlePlaceId ? `pid:${googlePlaceId}` : '',
            phoneE164 ? `ph:${phoneE164}` : '',
            emailPrimary ? `em:${emailPrimary}` : '',
          ].filter(Boolean);

          if (options.deduplicate) {
            const isDup =
              dedupeTokens.some((tok) => seenKeys.has(tok)) ||
              (googlePlaceId && options.existingPlaceIdsSet.has(googlePlaceId));
            if (isDup) {
              excludedDuplicates++;
              continue;
            }
          }
          dedupeTokens.forEach((tok) => seenKeys.add(tok));

          const isPreviouslyContacted =
            (phoneE164 && options.existingContactedSet.has(phoneE164.toLowerCase())) ||
            (emailPrimary && options.existingContactedSet.has(emailPrimary.toLowerCase())) ||
            (emailSecondary && options.existingContactedSet.has(emailSecondary.toLowerCase())) ||
            (googlePlaceId && options.existingContactedSet.has(googlePlaceId.toLowerCase())) ||
            false;

          if (options.excludePreviouslyContacted && isPreviouslyContacted) {
            excludedPreviouslyContacted++;
            continue;
          }

          const tags: string[] = [];
          if (options.autoTag) {
            tags.push(websiteClean ? 'Has Website' : 'No Website');
            tags.push(emailPrimary || emailSecondary ? 'Has Email' : 'No Email');
            if (phoneE164) tags.push('Has Phone');
            if (phoneE164 && (emailPrimary || emailSecondary)) tags.push('Multi-Channel Ready');
            tags.push(businessStatus);
            if (ratingNum >= 4.8) tags.push('Top Rated (4.8+)');
            if (reviewCountNum >= 100) tags.push('High Reviews (100+)');

            if (options.customAutoTagRules) {
              for (const rule of options.customAutoTagRules) {
                if (!rule.enabled || !rule.tagName) continue;
                let matched = false;
                if (rule.field === 'websiteClean') {
                  matched = rule.operator === 'empty' ? !websiteClean : Boolean(websiteClean);
                } else if (rule.field === 'rating') {
                  matched = rule.operator === 'gte' && ratingNum >= parseFloat(rule.value || '0');
                } else if (rule.field === 'reviewCount') {
                  matched = rule.operator === 'gte' && reviewCountNum >= parseInt(rule.value || '0', 10);
                } else if (rule.field === 'businessStatus') {
                  matched = rule.operator === 'equals' && businessStatus.toLowerCase() === rule.value.toLowerCase();
                } else if (rule.field === 'emailPrimary') {
                  matched = rule.operator === 'not_empty' ? Boolean(emailPrimary) : !emailPrimary;
                } else if (rule.field === 'phoneE164') {
                  matched = rule.operator === 'not_empty' ? Boolean(phoneE164) : !phoneE164;
                }
                if (matched && !tags.includes(rule.tagName)) {
                  tags.push(rule.tagName);
                }
              }
            }
          }

          eligibleLeads.push({
            googlePlaceId: googlePlaceId.slice(0, 256),
            businessName: businessName.slice(0, 300),
            keywordSource: keywordSource.slice(0, 200),
            category: category.slice(0, 200),
            businessStatus,
            yearsInBusiness: yearsInBusiness.slice(0, 64),
            rating: ratingNum,
            reviewCount: reviewCountNum,
            reviewHighlight,
            serviceHighlights,
            phoneE164,
            emailPrimary,
            emailSecondary,
            websiteClean,
            completeAddress,
            city,
            state,
            country,
            googleMapsUrl,
            pipelineState: 'NEW_LEAD',
            tags: tags.slice(0, 20),
            doNotContact: false,
            previouslyContacted: Boolean(isPreviouslyContacted),
            stickyWhatsappAccountId: '',
            stickyGmailAccountId: '',
            dealValue: 0,
            notes: '',
          });
        }

        resolve({
          totalRows: rows.length,
          eligibleLeads,
          noWebsiteCount,
          openCount,
          closedCount,
          statusUnknownCount,
          hasEmailCount,
          hasPhoneCount,
          excludedClosed,
          excludedDuplicates,
          excludedPreviouslyContacted,
          detectedColumns,
        });
      },
      error: (err) => reject(err),
    });
  });
}

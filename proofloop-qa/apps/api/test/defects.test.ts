import { describe, expect, it } from 'vitest';
import { AGE_BUCKET_KEYS, ageBucketOf, createdAtRange, DAY_MS } from '../src/services/defects/ageing';
import { csvCell, csvRow } from '../src/services/defects/csv';
import { planRankedPage } from '../src/services/defects/defect-query';
import { nameAssignees, readChanges } from '../src/services/defects/history';
import { rankSimilar, searchTokens, tokenize, tokenSimilarity } from '../src/services/defects/similarity';
import { buildTrends, weekStart, type TrendDefect } from '../src/services/defects/trends';
import { allowedTransitions, canTransition, closedAtAfter, isReopen } from '../src/services/defects/workflow';
import { listDefectsQuerySchema } from '../src/validations/defect.validation';

const NOW = new Date('2026-12-16T12:00:00.000Z'); // a Wednesday
const daysAgo = (days: number) => new Date(NOW.getTime() - days * DAY_MS);

describe('workflow', () => {
  it.each([
    ['OPEN', ['IN_PROGRESS', 'CLOSED']],
    ['IN_PROGRESS', ['OPEN', 'IN_REVIEW', 'CLOSED']],
    ['IN_REVIEW', ['IN_PROGRESS', 'CLOSED']],
    ['CLOSED', ['OPEN']],
    ['toString', []],
  ])('allowedTransitions_from%s_returnsNextStates', (from, expected) => {
    expect(allowedTransitions(from)).toEqual(expected);
  });

  it('canTransition_skippedOrUnchangedState_rejectsSkipAndAcceptsSame', () => {
    expect(canTransition('OPEN', 'IN_REVIEW')).toBe(false);
    expect(canTransition('CLOSED', 'IN_PROGRESS')).toBe(false);
    expect(canTransition('CLOSED', 'CLOSED')).toBe(true);
  });

  it('closedAtAfter_closeKeepReopen_setsKeepsAndClears', () => {
    const earlier = daysAgo(3);
    expect(closedAtAfter('OPEN', 'CLOSED', null, NOW)).toBe(NOW);
    expect(closedAtAfter(null, 'CLOSED', null, NOW)).toBe(NOW);
    expect(closedAtAfter('CLOSED', 'CLOSED', earlier, NOW)).toBe(earlier);
    expect(closedAtAfter('CLOSED', 'OPEN', earlier, NOW)).toBeNull();
  });

  it('isReopen_onlyWhenLeavingClosed_returnsTrue', () => {
    expect(isReopen('CLOSED', 'OPEN')).toBe(true);
    expect(isReopen('CLOSED', 'CLOSED')).toBe(false);
    expect(isReopen('OPEN', 'IN_PROGRESS')).toBe(false);
  });
});

describe('ageing', () => {
  it.each([[0, '0-7'], [7.9, '0-7'], [8, '8-30'], [30.9, '8-30'], [31, '31-90'], [91, '91+'], [-1, '0-7']])(
    'ageBucketOf_%sDaysOld_returns%s',
    (days, bucket) => {
      expect(ageBucketOf(daysAgo(days), NOW)).toBe(bucket);
    },
  );

  it('createdAtRange_forEveryBucket_agreesWithAgeBucketOf', () => {
    const inRange = (date: Date, key: (typeof AGE_BUCKET_KEYS)[number]) => {
      const { gt, lte } = createdAtRange(key, NOW);
      return (!gt || date > gt) && (!lte || date <= lte);
    };
    for (const days of [0, 7, 7.99, 8, 30, 30.99, 31, 90, 90.99, 91, 400]) {
      const date = daysAgo(days);
      expect(AGE_BUCKET_KEYS.filter((key) => inRange(date, key))).toEqual([ageBucketOf(date, NOW)]);
    }
  });
});

describe('similarity', () => {
  it('tokenize_withStopWordsPluralsAndPunctuation_returnsDistinctStems', () => {
    expect([...tokenize('The Login errors: login ERROR on a class!')]).toEqual(['login', 'error', 'class']);
  });

  it('tokenSimilarity_identicalDisjointEmpty_returnsOneZeroZero', () => {
    expect(tokenSimilarity(tokenize('login fails'), tokenize('Login fails'))).toBe(1);
    expect(tokenSimilarity(tokenize('login'), tokenize('avatar'))).toBe(0);
    expect(tokenSimilarity(new Set(), new Set())).toBe(0);
  });

  it('searchTokens_longTitle_returnsLongestTokensUpToLimit', () => {
    expect(searchTokens('ab abcd abcdef', 2)).toEqual(['abcdef', 'abcd']);
  });

  it('rankSimilar_mixedCandidates_returnsBestFirstAndDropsUnrelated', () => {
    const candidates = [
      { id: 1, title: 'Avatar upload broken', description: 'png rejected' },
      { id: 2, title: 'Login button disabled on Safari', description: 'cannot sign in' },
      { id: 3, title: 'Login button does nothing', description: 'cannot sign in after click' },
    ];
    const result = rankSimilar({ title: 'Login button does nothing', description: 'cannot sign in' }, candidates);
    expect(result.map((match) => match.id)).toEqual([3, 2]);
  });

  it('rankSimilar_draftWithoutDescription_scoresTitleOnly', () => {
    const [match] = rankSimilar({ title: 'Login fails' }, [{ title: 'Login fails', description: 'long unrelated text' }]);
    expect(match.score).toBe(1);
  });

  it('rankSimilar_manyMatches_isLimited', () => {
    expect(rankSimilar({ title: 'Login' }, Array.from({ length: 9 }, () => ({ title: 'login' })), 5)).toHaveLength(5);
  });
});

describe('csv', () => {
  it.each(['=1+1', '+1', '-1', '@SUM(A1)', '\t=1', ' =1', '\uFF1D1'])('csvCell_formula%j_isPrefixedWithApostrophe', (text) => {
    expect(csvCell(text)).toBe(`"'${text}"`);
  });

  it('csvRow_quotesNewlinesNullAndDate_areEscaped', () => {
    expect(csvRow(['say "hi"', 'a\nb', null, NOW, 'x-y'])).toBe('"say ""hi""","a\nb","","2026-12-16T12:00:00.000Z","x-y"\r\n');
  });
});

describe('planRankedPage', () => {
  const groups = [{ value: 'CRITICAL', count: 2 }, { value: 'HIGH', count: 3 }, { value: 'LOW', count: 1 }];

  it('planRankedPage_pageAcrossGroups_takesTheRestOfOneAndTheStartOfTheNext', () => {
    expect(planRankedPage(groups, 1, 3)).toEqual([{ value: 'CRITICAL', skip: 1, take: 1 }, { value: 'HIGH', skip: 0, take: 2 }]);
  });

  it('planRankedPage_noLimitOrOffsetPastEnd_returnsAllOrNothing', () => {
    expect(planRankedPage(groups, 0).map((slice) => slice.take)).toEqual([2, 3, 1]);
    expect(planRankedPage(groups, 6, 10)).toEqual([]);
  });
});

describe('history', () => {
  it('readChanges_malformedDetails_returnsEmptyList', () => {
    expect([null, 'x', [], {}, { changes: 'x' }, { changes: { a: 1 } }].map(readChanges)).toEqual([[], [], [], [], [], []]);
  });

  it('nameAssignees_knownUnknownAndNull_areResolved', () => {
    const changes = readChanges({ changes: { assigneeId: { from: 'u1', to: 'gone' }, status: { from: 'OPEN', to: null } } });
    expect(nameAssignees(changes, new Map([['u1', 'Ada Lovelace']]))).toEqual([
      { field: 'assignee', from: 'Ada Lovelace', to: 'Deleted user' },
      { field: 'status', from: 'OPEN', to: null },
    ]);
  });
});

describe('trends', () => {
  const defect = (id: string, over: Partial<TrendDefect>): TrendDefect => ({
    id, severity: 'HIGH', status: 'OPEN', createdAt: daysAgo(1), closedAt: null, ...over,
  });

  it('weekStart_sundayAndMonday_returnTheirMonday', () => {
    expect(weekStart(new Date('2026-12-13T23:59:59Z')).toISOString()).toBe('2026-12-07T00:00:00.000Z');
    expect(weekStart(new Date('2026-12-14T00:00:00Z')).toISOString()).toBe('2026-12-14T00:00:00.000Z');
  });

  it('buildTrends_withoutDefects_returnsNullMeanAndEmptyWeeks', () => {
    const trends = buildTrends([], [], 2, NOW);
    expect(trends.meanHoursToResolve).toBeNull();
    expect(trends.weekly).toEqual([
      { weekStart: '2026-12-07', opened: 0, closed: 0 },
      { weekStart: '2026-12-14', opened: 0, closed: 0 },
    ]);
  });

  it('buildTrends_mixedDefects_countsWeeksSeveritiesAgeingAndReopens', () => {
    const trends = buildTrends(
      [
        defect('new', { severity: 'CRITICAL' }),
        defect('old', { createdAt: daysAgo(100), status: 'IN_REVIEW' }),
        defect('closed', { createdAt: daysAgo(3), closedAt: daysAgo(1), status: 'CLOSED' }),
        defect('closed-before-window', { createdAt: daysAgo(200), closedAt: daysAgo(150), status: 'CLOSED' }),
        defect('legacy', { createdAt: daysAgo(200), status: 'CLOSED' }),
      ],
      ['new', 'new', 'old', 'deleted'],
      2,
      NOW,
    );
    expect(trends.weekly).toEqual([
      { weekStart: '2026-12-07', opened: 1, closed: 0 },
      { weekStart: '2026-12-14', opened: 1, closed: 1 },
    ]);
    expect(trends).toMatchObject({ activeCount: 2, resolvedCount: 1, meanHoursToResolve: 48, closedWithoutDate: 1, reopenCount: 3, reopenedDefects: 2 });
    expect(trends.openBySeverity.map((row) => row.count)).toEqual([1, 1, 0, 0]);
    expect(trends.ageing.map((row) => row.count)).toEqual([1, 0, 0, 1]);
  });
});

describe('listDefectsQuerySchema', () => {
  it('parse_commaSeparatedStatus_returnsArrayAndDefaults', () => {
    expect(listDefectsQuerySchema.parse({ status: 'OPEN,CLOSED' })).toEqual({ status: ['OPEN', 'CLOSED'], offset: 0, sort: 'createdAt', order: 'desc' });
  });

  it.each([{ status: 'OPEN,DONE' }, { severity: '' }, { age: '5' }, { sort: 'password' }])('parse_unknownValue%j_isRejected', (query) => {
    expect(listDefectsQuerySchema.safeParse(query).success).toBe(false);
  });
});

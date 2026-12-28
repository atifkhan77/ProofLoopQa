import { describe, expect, it } from 'vitest';
import { failureMessage, isSlackWebhookUrl } from '../src/notifier';

describe('notifier', () => {
  it.each([
    ['https://hooks.slack.com/services/T0/B0/x', true],
    ['http://hooks.slack.com/services/T0/B0/x', false],
    ['https://hooks.slack.com.evil.example/x', false],
    ['https://hooks.slack.com:8443/x', false],
    ['not a url', false],
  ])('isSlackWebhookUrl_%s_is%s', (url, expected) => {
    expect(isSlackWebhookUrl(url)).toBe(expected);
  });

  it('failureMessage_projectNameWithSlackMarkup_isEscaped', () => {
    const message = failureMessage({ runId: 'RUN-001', trigger: 'MANUAL', passedCount: 1, failedCount: 2, projectName: '<!channel> & co' });
    expect(JSON.stringify(message)).not.toContain('<!channel>');
    expect(message.text).toContain('&lt;!channel&gt; &amp; co');
  });
});

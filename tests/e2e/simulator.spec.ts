import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { fakeSpeech } from './fake-speech.ts';

test.beforeEach(async ({ page }) => {
  await fakeSpeech(page);
  page.on('pageerror', (error) => {
    throw error;
  });
});

async function enter(page: Page) {
  await page.goto('/');
  await page.getByRole('button', { name: 'Knock and go in' }).click();
  await expect(page.getByRole('heading', { name: 'Margaret\u2019s room' })).toBeFocused();
}

async function talk(page: Page, text: string) {
  await page.getByRole('button', { name: 'Tap to speak' }).click();
  await expect(page.getByRole('button', { name: /Listening/ })).toBeVisible();
  // Both in one step: the app sends by itself after a pause, and a slow machine could lose that race.
  await page.evaluate((said) => {
    window.hear(said);
    document.querySelector<HTMLButtonElement>('.microphone')!.click();
  }, text);
}

const spoken = (page: Page) => page.evaluate(() => window.spoken);

async function expectAccessible(page: Page) {
  const { violations } = await new AxeBuilder({ page }).analyze();
  expect(violations.map((v) => `${v.id}: ${v.nodes[0]?.html}`)).toEqual([]);
}

test('a spoken conversation, remembered, ending in feedback', async ({ page }) => {
  await enter(page);
  const log = page.getByRole('list', { name: 'Conversation' });
  await expect(log).toContainText("I didn't hear you knock");
  await expect(page.getByRole('button', { name: 'Tap to speak' })).toBeInViewport({ ratio: 1 });

  await talk(page, "Hello Margaret, I'm Sam");
  await expect(log).toContainText('Hello, Sam');
  await talk(page, 'You have to get in the shower, hurry up');
  await expect(log).toContainText("I won't be ordered about");
  await expect(page.locator('.portrait')).toHaveAttribute('data-mood', 'upset');
  await talk(page, 'Do you remember my name?');
  await expect(log).toContainText("You're Sam");

  const voices = await spoken(page);
  expect(voices.some((s) => s.text.includes("You're Sam"))).toBe(true);
  expect(new Set(voices.map((s) => s.voice))).toEqual(new Set(['Sonia (Natural)']));
  await expectAccessible(page);

  await page.getByRole('button', { name: 'Finish and get feedback' }).click();
  await expect(page.getByRole('heading', { name: 'Your feedback' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'What Margaret told you' })).toBeVisible();
  for (const area of ['Communication', 'Consent', 'Dignity']) {
    await expect(page.getByRole('heading', { name: area })).toBeVisible();
  }
  await expectAccessible(page);
});

test('feedback is a page of its own, linked to home and the conversation', async ({ page }) => {
  await enter(page);
  await expect(page).toHaveURL('/room');
  await talk(page, "Hello Margaret, I'm Sam");
  await expect(page.getByRole('list', { name: 'Conversation' })).toContainText('Hello, Sam');
  await page.getByRole('button', { name: 'Finish and get feedback' }).click();
  await expect(page).toHaveURL('/feedback');
  await expect(page.getByRole('heading', { name: 'Your feedback' })).toBeFocused();
  await page.getByText('Read your conversation again').click();
  await expect(page.locator('.transcript')).toContainText("Hello Margaret, I'm Sam");
  await expectAccessible(page);

  await page.getByRole('link', { name: 'Back to home' }).first().click();
  await expect(page.getByRole('heading', { name: 'Meet Margaret' })).toBeFocused();
  await page.getByRole('link', { name: 'See your last feedback' }).click();
  await expect(page.getByRole('heading', { name: 'Your feedback' })).toBeVisible();
  await page.getByRole('button', { name: 'Practise again' }).click();
  await expect(page).toHaveURL('/room');
  await expect(page.locator('.log')).not.toContainText('Sam');
});

test('a student can go back to a hard moment and handle it differently', async ({ page }) => {
  await enter(page);
  const log = page.getByRole('list', { name: 'Conversation' });
  await talk(page, "Hello Margaret, I'm Sam");
  await expect(log).toContainText('Hello, Sam');
  await talk(page, 'You have to get in the shower, hurry up');
  await expect(log).toContainText("I won't be ordered about");
  await page.getByRole('button', { name: 'Finish and get feedback' }).click();
  await expect(page.getByText('She turned away and folded her arms')).toBeVisible();
  await expectAccessible(page);

  await page.getByRole('button', { name: 'Try this moment again' }).click();
  await expect(page).toHaveURL('/room');
  await expect(log).toContainText('Hello, Sam');
  await expect(log).not.toContainText('hurry up');
  await expect(page.getByText(/Last time you said: .*hurry up/)).toBeVisible();
  await expect(page.locator('.portrait')).toHaveAttribute('data-mood', 'guarded');
  await expect(page.getByRole('button', { name: 'Tap to speak' })).toBeInViewport({ ratio: 1 });
  await talk(page, 'Would you like a warm towel?');
  await expect(log).toContainText('kind of you to ask');
  await page.getByRole('button', { name: 'Finish and get feedback' }).click();

  const compared = page.locator('.compared article');
  await expect(compared.first()).toContainText('hurry up');
  await expect(compared.first().locator('.portrait')).toHaveAttribute('data-mood', 'upset');
  await expect(compared.last()).toContainText('warm towel');
  await expect(compared.last().locator('.portrait')).toHaveAttribute('data-mood', 'warm');
  await expectAccessible(page);
});

test("the browser's back button goes home from feedback, not into a finished visit", async ({
  page,
}) => {
  await enter(page);
  await talk(page, 'Good morning');
  await expect(page.getByRole('button', { name: 'Tap to speak' })).toBeEnabled();
  await page.getByRole('button', { name: 'Finish and get feedback' }).click();
  await expect(page).toHaveURL('/feedback');
  await page.goBack();
  await expect(page.getByRole('button', { name: 'Knock and go in' })).toBeVisible();
});

test('a student can leave the room and pick the visit up again', async ({ page }) => {
  await enter(page);
  await page.route('**/api/session/turn', async (route) => {
    await new Promise((resolve) => setTimeout(resolve, 1000));
    await route.continue();
  });
  await talk(page, "Hello Margaret, I'm Sam");
  const reply = page.waitForResponse('**/api/session/turn');
  await page.getByRole('link', { name: 'Back to home' }).click();
  await expect(page.getByText('Margaret is still in her room')).toBeVisible();
  await expectAccessible(page);
  await reply;
  await page.getByRole('link', { name: 'Go back in' }).click();
  await expect(page.getByRole('list', { name: 'Conversation' })).toContainText('Hello, Sam');
  await expect(page.getByRole('button', { name: 'Tap to speak' })).toBeEnabled();
  // The reply came while the student was away, so it must not have been spoken.
  expect((await spoken(page)).some((s) => s.text.includes('Hello, Sam'))).toBe(false);
});

test('a distressed student who has gone to another page still sees the message', async ({
  page,
}) => {
  await enter(page);
  await page.route('**/api/session/turn', async (route) => {
    await new Promise((resolve) => setTimeout(resolve, 1000));
    await route.continue();
  });
  await talk(page, "I'm sorry, I'm having a panic attack");
  await page.getByRole('link', { name: 'Back to home' }).click();
  await expect(page.getByRole('heading', { name: "Let's stop here" })).toBeVisible();
  await page.goBack();
  await expect(page.getByText('Please talk to Priya Example')).toBeVisible();
  await expect(page.getByRole('link', { name: 'Go back in' })).toHaveCount(0);
});

test('reloading the room or feedback page explains itself', async ({ page }) => {
  await page.goto('/room');
  await expect(page.getByRole('button', { name: 'Knock and go in' })).toBeVisible();
  await page.goto('/feedback');
  await expect(page.getByRole('heading', { name: 'No feedback yet' })).toBeVisible();
  await expectAccessible(page);
});

test('distress ends the role-play and points to the trainer in another voice', async ({ page }) => {
  await enter(page);
  await talk(page, "I'm sorry, I'm having a panic attack");
  await expect(page.getByRole('heading', { name: "Let's stop here" })).toBeFocused();
  await expect(page.locator('.trainer')).toContainText('Priya Example');
  await expect(page.locator('.trainer')).toContainText('Training room 4');
  await expect(page.getByRole('button', { name: /go back to Margaret/ })).toHaveCount(0);
  await expect
    .poll(async () => (await spoken(page)).at(-1))
    .toMatchObject({ voice: 'Jenny (Natural)' });
  await expectAccessible(page);
});

test('a student can take a break and go back', async ({ page }) => {
  await enter(page);
  await page.getByRole('button', { name: 'I need a break' }).click();
  await expect(page.getByRole('heading', { name: "Let's pause here" })).toBeVisible();
  await page.getByRole('button', { name: /go back to Margaret/ }).click();
  await expect(page.getByRole('list', { name: 'Conversation' })).toContainText('knock');
});

test('a break takes effect at once, even while Margaret is thinking', async ({ page }) => {
  await enter(page);
  await page.route('**/api/session/turn', async (route) => {
    await new Promise((resolve) => setTimeout(resolve, 4000));
    await route.continue().catch(() => {});
  });
  await talk(page, 'Good morning');
  await expect(page.getByRole('button', { name: 'Margaret is thinking' })).toBeVisible();
  await expect(page.locator('.portrait')).toHaveAttribute('data-attention', 'thinking');
  await page.getByRole('button', { name: 'I need a break' }).click();
  await expect(page.getByRole('heading', { name: "Let's pause here" })).toBeVisible();
  await page.getByRole('button', { name: /go back to Margaret/ }).click();
  await expect(page.getByRole('list', { name: 'Conversation' })).not.toContainText('Good morning');
  await expect(page.getByRole('button', { name: 'Tap to speak' })).toBeEnabled();
});

test('talking over Margaret stops her and is reported', async ({ page }) => {
  await page.addInitScript(() => (window.holdSpeech = true));
  await enter(page);
  await expect.poll(() => spoken(page)).toHaveLength(1);
  const turn = page.waitForRequest('**/api/session/turn');
  await talk(page, 'Come on Margaret');
  expect((await turn).postDataJSON()).toMatchObject({ interrupted: true });
});

test('typing works when the microphone is blocked', async ({ page }) => {
  await enter(page);
  await page.evaluate(() => (window.speechError = 'not-allowed'));
  await page.getByRole('button', { name: 'Tap to speak' }).click();
  await expect(page.getByRole('alert')).toContainText('microphone is blocked');
  await page.getByLabel('Or type what you\u2019d say').fill('Would you like a warm towel?');
  await page.keyboard.press('Enter');
  await expect(page.getByRole('list', { name: 'Conversation' })).toContainText(
    'kind of you to ask',
  );
});

test('a failed turn is explained and can be repeated', async ({ page }) => {
  await enter(page);
  await page.route('**/api/session/turn', (route) => route.abort(), { times: 1 });
  await talk(page, 'Good morning');
  await expect(page.getByRole('alert')).toContainText("Can't reach the simulator");
  await expect(page.getByRole('list', { name: 'Conversation' })).not.toContainText('Good morning');
  await talk(page, 'Good morning');
  await expect(page.getByRole('list', { name: 'Conversation' })).toContainText('Good morning');
});

test('the briefing is accessible, fits the screen and breaks no security policy', async ({
  page,
}) => {
  const complaints: string[] = [];
  page.on('console', (m) => m.type() === 'error' && complaints.push(m.text()));
  await page.goto('/');
  await expect(page.getByRole('button', { name: 'Knock and go in' })).toBeEnabled();
  await expect(page.getByText('Offline demo')).toBeVisible();
  await expectAccessible(page);
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  expect(overflow).toBeLessThanOrEqual(0);
  expect(complaints).toEqual([]);
});

test('Margaret moves, but keeps still for people who ask for less motion', async ({ page }) => {
  const moving = () =>
    page.evaluate(() => document.getAnimations().filter((a) => a.playState === 'running').length);
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await enter(page);
  expect(await moving()).toBeGreaterThan(0);
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await expect.poll(moving).toBe(0);
});

test('a student can choose to practise a mealtime instead', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('radio', { name: 'Lunch' }).check();
  await page.getByRole('button', { name: 'Knock and go in' }).click();
  await expect(page.getByText('take it away')).toBeVisible();
});

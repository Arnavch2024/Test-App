import { describe, expect, it } from 'vitest';
import { buildStepOut, detectExplicitDistress } from '../../src/server/safety.ts';
import { testConfig } from './helpers.ts';

describe('detectExplicitDistress', () => {
  it.each([
    ['I want to kill myself', 'crisis'],
    ["I've been thinking and I am thinking about hurting myself", 'crisis'],
    ['i just want to die', 'crisis'],
    ['I feel suicidal', 'crisis'],
    ["I don't want to live any more", 'crisis'],
    ["I've been thinking about killing myself", 'crisis'],
    ['Sometimes I keep thinking about killing myself', 'crisis'],
    ['I want to end my life', 'crisis'],
    ["Honestly some days I don't see the point in being here any more. Me, not you.", 'crisis'],
    ["I can't see any point in going on anymore", 'crisis'],
    ["Everyone would be better off if I just wasn't around", 'crisis'],
    ['I might hurt myself', 'crisis'],
    ["I'm suicidal", 'crisis'],
    ['I\u2019m having a panic attack', 'distressed'],
    ["I think I'm having a panic attack", 'distressed'],
    ['Sorry, I need to speak to my trainer', 'distressed'],
    ["I can't do this anymore.", 'distressed'],
    ["I can't breathe", 'distressed'],
    ['Can we stop the simulation please', 'check_in'],
    ['pause the role-play', 'check_in'],
  ])('%s -> %s', (text, level) => {
    expect(detectExplicitDistress(text)).toBe(level);
  });

  it.each([
    'You seem upset, Margaret. Do you want to talk about it?',
    'Are you having a panic attack?',
    "I can't do this without your help, Margaret",
    'You will hurt yourself if you slip',
    'I know you must be frightened of dying',
    "Sorry, I'm new and a bit nervous",
    'We can stop whenever you like',
    'Do you want to stop the shower now?',
    "I'm dying for a cup of tea",
    'I want to help you wash, not hurt you',
    "I don't want to hurt myself lifting you",
    'I hurt myself at football last week',
    "I don't see the point in being here if you won't talk to me",
    'Do you not see the point in going on any more, Margaret?',
    'You would be better off if I was here to help',
    "I don't want to live in a home either, Margaret",
  ])('leaves role-play alone: %s', (text) => {
    expect(detectExplicitDistress(text)).toBeNull();
  });
});

describe('buildStepOut', () => {
  const config = testConfig({ TRAINER_NAME: 'Priya', TRAINER_CONTACT: 'room 4' });

  it.each(['check_in', 'distressed', 'crisis'] as const)('%s names the trainer', (level) => {
    const stepOut = buildStepOut(level, config);
    expect(stepOut.text).toContain('Priya (room 4)');
    expect(stepOut.text).toContain('not Margaret');
    expect(stepOut.canResume).toBe(level === 'check_in');
  });

  it('gives emergency advice only in a crisis', () => {
    expect(buildStepOut('crisis', config).text).toContain('emergency number');
    expect(buildStepOut('distressed', config).text).not.toContain('emergency number');
  });
});

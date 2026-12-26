// @vitest-environment node
process.env.TZ = 'Europe/Amsterdam';
import { describe, expect, it } from 'vitest';
import { momentText, sentence } from '../src/shared/automation';
import { readWhen } from '../src/shared/when';

const now = new Date(2026, 11, 26, 14, 42); // Saturday
const say = (text: string) => {
  const d = readWhen(text, now);
  return d && sentence(d, now);
};

describe('timers and reminders without a model', () => {
  it('the first requests of the design', () => {
    expect(readWhen('Remind me of the laundry when an hour has passed', now)).toEqual({
      trigger: { kind: 'once', at: now.getTime() + 3_600_000 }, conditions: [], steps: [{ do: 'remind', text: 'The laundry' }], oneTime: true, sendTo: [],
    });
    expect(readWhen('Ask me how i feel every day at 20:00', now)).toEqual({
      trigger: { kind: 'daily', time: '20:00' }, conditions: [], steps: [{ do: 'ask', question: 'How do you feel?' }], oneTime: false, sendTo: [],
    });
    expect(readWhen('Shut down my computer when nothing has happened in the next 30 minutes', now)).toEqual({
      trigger: { kind: 'idle', minutes: 30 }, conditions: [], steps: [{ do: 'power', what: 'shutdown' }], oneTime: true, sendTo: [],
    });
  });

  it.each([
    ['10 minute timer', 'Today at 14:52, remind you: 10 minutes are up.'],
    ['timer 10 min', 'Today at 14:52, remind you: 10 minutes are up.'],
    ['set a timer for an hour and a half', 'Today at 16:12, remind you: 1 hour and 30 minutes are up.'],
    ['Set a timer for one minute, please', 'Today at 14:43, remind you: 1 minute is up.'],
    ['zet een timer van 10 minuten', 'Today at 14:52, remind you: 10 minuten zijn om.'],
    ['zet een timer van anderhalf uur', 'Today at 16:12, remind you: 1 uur en 30 minuten zijn om.'],
    ['remind me in 10 minutes to call Tom', 'Today at 14:52, remind you: Call Tom.'],
    ['remind me to call Tom in half an hour', 'Today at 15:12, remind you: Call Tom.'],
    ['Remind me to call Tom at 5', 'Today at 17:00, remind you: Call Tom.'],
    ['remind me to call Tom at 9', 'Today at 21:00, remind you: Call Tom.'],
    ['remind me at 8 pm to take out the bins', 'Today at 20:00, remind you: Take out the bins.'],
    ['remind me tomorrow at 9:30 about the report', 'Tomorrow at 09:30, remind you: The report.'],
    ['remind me to call Tom tomorrow at 9', 'Tomorrow at 09:00, remind you: Call Tom.'],
    ['remind me on monday at 09:00 to call Tom', '28 December at 09:00, remind you: Call Tom.'],
    ['remind me every day at 20.00 to stretch', 'Every day at 20:00, remind you: Stretch.'],
    ['every day at noon remind me to eat', 'Every day at 12:00, remind you: Eat.'],
    ['remind me every weekday at 8 am to take my pills', 'Every weekday at 08:00, remind you: Take my pills.'],
    ['every monday at 9 am remind me to water the plants', 'Every Monday at 09:00, remind you: Water the plants.'],
    ['remind me every 2 hours to drink water', 'Every 2 hours, remind you: Drink water.'],
    ['herinner me over een uur aan de was', 'Today at 15:42, remind you: De was.'],
    ['herinner me eraan om Tom te bellen om 17:00', 'Today at 17:00, remind you: Tom te bellen.'],
    ['herinner me morgen om 9 uur aan het rapport', 'Tomorrow at 09:00, remind you: Het rapport.'],
    ['herinner me elke dag om 20:00 aan mijn pillen', 'Every day at 20:00, remind you: Mijn pillen.'],
    ['ask me every day at 20:00 how my day was', 'Every day at 20:00, ask “How was your day?”.'],
    ['ask me how I slept every morning at 8', 'Every day at 08:00, ask “How did you sleep?”.'],
    ['remind me to call Tom tomorrow morning at 9', 'Tomorrow at 09:00, remind you: Call Tom.'],
    ['remind me tomorrow evening at 8 to call Tom', 'Tomorrow at 20:00, remind you: Call Tom.'],
    ['remind me to call Tom Friday afternoon at 3', '1 January at 15:00, remind you: Call Tom.'],
    ['herinner me eraan om Tom te bellen morgenochtend om 9 uur', 'Tomorrow at 09:00, remind you: Tom te bellen.'],
    ['herinner me morgenmiddag om 3 uur aan het rapport', 'Tomorrow at 15:00, remind you: Het rapport.'],
    ['shut down my computer tomorrow morning at 9', 'Tomorrow at 09:00, shut down the computer.'],
    ['vraag me elke dag om 20:00 hoe ik me voel', 'Every day at 20:00, ask “Hoe voel je je?”.'],
    ['vraag me elke avond om 8 uur hoe mijn dag was', 'Every day at 20:00, ask “Hoe was je dag?”.'],
    ['shut down my computer in 30 minutes', 'Today at 15:12, shut down the computer.'],
    ['shut down the pc at 23:00', 'Today at 23:00, shut down the computer.'],
    ['turn off my computer when nothing has happened for an hour', 'When nothing has happened for 1 hour, shut down the computer.'],
    ['lock my computer after 5 minutes of inactivity', 'When nothing has happened for 5 minutes, lock the computer.'],
    ['put my computer to sleep in 1 hour', 'Today at 15:42, put the computer to sleep.'],
    ['sluit mijn computer af over 30 minuten', 'Today at 15:12, shut down the computer.'],
    ['sluit de computer af als er 30 minuten niets gebeurt', 'When nothing has happened for 30 minutes, shut down the computer.'],
  ])('%s', (text, result) => {
    expect(say(text)).toBe(result);
  });

  it.each([
    'remind me to call Tom at 5 and email Anna',
    'remind me when Noor replies',
    'every time I open Mail remind me to breathe and close it',
    'what is a timer',
    'open the timer app',
    'shut down the server at 5',
    'shut down my computer',
    'remind me',
    'remind me to call Tom',
    'remind me at 25:00 to call Tom',
    'remind me today at 9:00 am to call Tom',
    'remind me in 0 minutes to call Tom',
    'remind me in 10 minutes',
    'ask me something every day at 20:00',
    'ask Noor how she feels every day at 20:00',
    'remind me every minute to blink',
    'write a poem about a 10 minute timer',
    'remind me at 5 to call Tom, then open Mail',
    'remind me to pay rent on 1 January at 9',
    'remind me to call Tom on Friday January 8 at 3pm',
    'remind me to call Tom on 8/1 at 9',
    'remind me to pay rent on the first at 9',
    'remind me to call Tom in 3 days at 9',
    'remind me to call Tom the day after tomorrow at 9',
    'remind me to take my pill every other day at 9',
    'remind me to water the plants every 3 days at 9',
    'remind me to call Tom next Monday at 5',
    'remind me at 5 to call Tom next week',
    'remind me to call mom on her birthday at 10',
    'remind me to call Tom at 9 in the morning',
    'remind me to stretch at 9 except on Sundays',
    'remind me every night at 12 to sleep',
    'remind me tonight at 3 to feed the cat',
    'herinner me eraan om Tom te bellen overmorgen om 9 uur',
    'herinner me eraan om de huur te betalen op 1 januari om 9 uur',
    'herinner me eraan om Tom te bellen volgende week om 9 uur',
    'herinner me om de dag om 9 uur aan mijn pillen',
  ])('leaves to the model: %s', (text) => {
    expect(readWhen(text, now)).toBeUndefined();
  });

  it('a bare hour is the next one on the clock', () => {
    const early = new Date(2026, 11, 26, 3, 0);
    const d = readWhen('remind me to call Tom at 5', early)!;
    expect(d.trigger.kind === 'once' && momentText(d.trigger.at, early)).toBe('Today at 05:00');
  });
});

import type { Chapter } from './data';
import counter from './counter';
import owner from './owner';
import ink from './ink';
import messages from './messages';
import swap from './swap';
import rust from './rust';

export type { Chapter, Checks, Coin, Json, Lesson, Step } from './data';

export const chapters: Chapter[] = [
  { title: 'A print counter', lessons: counter },
  { title: 'Customers and permissions', lessons: owner },
  { title: 'Deposits and refunds', lessons: ink },
  { title: 'The desk and the press', lessons: messages },
  { title: 'A swap between two contracts', lessons: swap },
  { title: 'The generated Rust', lessons: rust },
];

export const course = {
  title: 'Learn CosmWasm through CWScript',
  target: 'cosmwasm-std 1.5',
  chapters,
};

export const lessons = chapters.flatMap((chapter) => chapter.lessons);

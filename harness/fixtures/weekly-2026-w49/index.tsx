import type { Page } from '@open-slide/core';
import logo from './assets/logo.svg';

const YEAR = '2026';
const WEEK = 'W49';
const Cover: Page = () => <div><img src={logo} alt="표지" /></div>;
const Content: Page = () => <div>격자 크기</div>;
export const meta = { title: 'Weekly Report 2026 W49', theme: 'demo-weekly' };
export default [Cover, Content] satisfies Page[];
export const notes: (string | undefined)[] = [undefined, '수심, 유속과 격자 크기를 비교한다.'];

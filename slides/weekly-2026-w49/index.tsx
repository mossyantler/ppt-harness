import type { Page } from '@open-slide/core';
import logo from './assets/logo.svg';

const YEAR = '2026';
const WEEK = 'W49';
const frame = { width: 1920, height: 1080, padding: '112px 144px',
  boxSizing: 'border-box', fontFamily: 'Malgun Gothic, sans-serif', color: '#123453',
  background: '#fff', fontSize: 36, lineHeight: 1.4 } as const;

const Cover: Page = () => (
  <div style={{ ...frame, background: '#122b44', color: '#fff' }}>
    <div style={{ fontWeight: 700, color: '#a6e5d2' }}>PPT HARNESS　 /　 {YEAR}　 {WEEK}</div>
    <h1 style={{ margin: '235px 0 32px', fontSize: 106, letterSpacing: -5 }}>발표 자료 검토 실습</h1>
    <div style={{ fontSize: 44 }}>기획안과 완성된 슬라이드 비교</div>
  </div>
);

const Summary: Page = () => (
  <div style={frame}>
    <div style={{ display: 'flex', gap: 25, alignItems: 'center' }}>
      <img src={logo} width={34} height={34} alt="" />
      <b>WEEKLY REPORT　 /　 {YEAR}　 {WEEK}</b>
    </div>
    <h1 style={{ margin: '112px 0 90px', fontSize: 82, letterSpacing: -4 }}>이번 주 연구 진행 사항</h1>
    <div style={{ borderTop: '3px solid #173858', padding: '48px 0', fontSize: 46 }}>
      <b style={{ marginRight: 100 }}>01　기획</b> 활동 두 건의 발표 순서와 제목 결정
    </div>
    <div style={{ borderTop: '2px solid #b7c7d8', padding: '48px 0', fontSize: 46 }}>
      <b style={{ marginRight: 100 }}>02　검토</b> 표지와 요약의 글자 크기, 여백, 그림 경로 확인
    </div>
    <div style={{ marginTop: 128, fontSize: 28 }}>실습용 예제　　 02 / 02</div>
  </div>
);

export const meta = { title: 'Weekly Report 2026 W49', createdAt: '2026-12-17T08:48:33.135Z' };
export default [Cover, Summary] satisfies Page[];
export const notes = [undefined, '기획 순서와 화면에 표시한 순서를 비교합니다.'];

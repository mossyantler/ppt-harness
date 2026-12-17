# Deck Spec과 open-slide 연결

검사기는 JSX를 수정하거나 실행하지 않는다. 덱 분석기가 반환한 순서, 실제 소스의 기본 내보내기 배열, Slide Map, 렌더링된 페이지를 같은 순번에서 대조한다. 제목이 같아도 슬라이드 ID로 구분한다.

```json
{
  "schemaVersion": "1.0",
  "deckId": "demo",
  "slides": [
    {"slideId": "results", "component": "Results", "source": "pages/Results.tsx"}
  ]
}
```

`source`는 `slides/demo/` 기준 경로다. 진입점에 직접 정의한 컴포넌트는 `index.tsx`를 쓴다. 위 예에서 진입점은 `import Results from './pages/Results'`로 가져와 `export default [Results]`로 내보낸다. 이름 있는 내보내기를 가져온 경우에도 배열에 쓴 지역 이름을 `component`로 기록한다. 노트는 진입점의 `export const notes` 배열 순서로 비교하며 생략하거나 `undefined`인 항목은 빈 문자열로 취급한다.

## 렌더링 계약

아래 예는 첫 블록이 왼쪽 너비의 60%를 차지하는 두 열을 만든다. 속성은 React 컴포넌트를 거쳐 실제 HTML 요소까지 전달해야 한다.

```tsx
<section data-harness-slide-id="results" data-harness-layout="split"
  data-harness-direction="left" data-harness-ratio="0.6">
  <h1 data-harness-title>실험 결과</h1>
  <div style={{ display: 'grid', gridTemplateColumns: '3fr 2fr', gap: 24 }}>
    <figure data-harness-block-id="figure-01" data-harness-block-type="figure"
      data-harness-asset-id="asset-01" style={{ margin: 0 }}>
      <img src={result} alt="실험 결과 그래프" style={{ width: '100%' }} />
      <figcaption>실험 결과 비교</figcaption>
    </figure>
    <p data-harness-block-id="text-01" data-harness-block-type="text">
      실험 조건별 결과를 비교했다.
    </p>
  </div>
  <footer data-harness-chrome>01</footer>
</section>
```

- 페이지마다 보이는 슬라이드 루트 하나와 그 안에 제목 하나를 둔다. 블록은 명세 배열 순서로 배치한다. 페이지 번호처럼 명세 밖의 공통 표기는 `data-harness-chrome`으로 표시한다. 루트 안에서 제목·블록·공통 표기에 속하지 않는 문구는 검토 대상으로 남긴다.
- `data-harness-layout`은 `text`, `cover`, `split`, `wide`, `table`, `comparison` 중 명세 값을 사용한다. direction과 ratio는 명세에 있을 때 표시한다. split 또는 방향·비율이 지정된 배치는 두 블록의 실제 가로 위치와 겹침을 검사한다. direction은 첫 블록의 위치이고 ratio는 두 블록 너비 합에서 첫 블록이 차지하는 비율이다. 간격은 제외하며 실측 오차는 0.01까지 허용한다. 다른 배치의 유형은 DOM 선언과 대조하며 시각적 구성을 추론하지 않는다.
- 텍스트는 블록의 `innerText`로 비교한다. 도입부가 있으면 내부 요소에 각각 `data-harness-intro`, `data-harness-content`를 표시한다. 강조 구절은 strong, em 또는 `data-harness-emphasis`로 표시한다. 문자열 비교 시 유니코드 NFC와 연속 공백을 정규화한다.
- 그림 블록에는 보이는 img 하나를 둔다. 자산 ID는 블록이나 img에 지정한다. 설명은 figcaption, 출처는 `data-harness-source`로 표시한다. 승인 파일은 `sources/<deckId>/`에서 자산 경로를 해석해 SHA-256을 계산한다. 렌더러는 로드된 img의 currentSrc에서 같은 출처 또는 data URL의 바이트를 다시 읽어 SHA-256을 계산한다. 두 해시를 각각 명세와 비교한다. 같은 URL의 응답이 바뀌면 최초 표시 시점과 다를 수 있다.
- 표는 table 자체 또는 table 하나를 감싼 요소에 블록 속성을 둔다. 보이는 행별 th·td 문자열을 순서대로 비교한다. columns가 있으면 첫 행으로 붙인다. 병합 셀을 가상 셀로 확장하지 않는다. 단위는 `data-harness-unit`, 표 설명은 caption을 사용한다. 표와 그림 설명 모두 `data-harness-caption`도 지원한다.

## 검사 결과

`checkConsistency({spec,map,components,pages,root,slides,full})`에서 root는 저장소 절대 경로, slides는 덱들을 담은 디렉터리의 절대 경로다. 스키마 검사를 마친 입력을 사용한다. 렌더러는 기존 text와 image를 유지하고 표시가 있는 페이지에 slideId, title, layout, blocks, frameCount, unmappedText를 추가한다. 각 블록에는 id, type, text, x, y, w, h와 유형별 rows, assetId, sha256 등의 값이 들어간다.

불일치는 `ERROR`, 증거 부족은 `UNVERIFIED`이며 둘 다 `blocking: true`다. full 검사에서는 렌더링 장수도 확인한다. 렌더링을 생략하면 화면 검사는 미확인으로 남는다. 동적 노트, 간접 재내보내기 등 정의를 추적할 수 없는 코드, 해시를 얻지 못한 외부 이미지, 미지원 블록과 사용자 정의 배치도 미확인으로 남긴다. 기존 DOM 표시가 없는 덱은 일반 렌더링 검사를 그대로 사용할 수 있다.

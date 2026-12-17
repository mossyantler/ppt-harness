# Deck Spec 1.0

[덱 스키마](../harness/schemas/deck.schema.json)와 [참조 검사](../harness/schemas/index.mjs)가 구조와 연결을 검사한다. 일반 덱은 sources/<id>/deck.json, 주간 보고는 Markdown 원문에서 같은 형식의 명세를 읽는다.

```json
{
  "schemaVersion": "1.0",
  "deckId": "generic-basic",
  "profile": "generic",
  "title": "Example",
  "language": "ko",
  "revision": 1,
  "slides": [
    {
      "id": "slide-1",
      "role": "detail",
      "title": "Example",
      "layout": {"type":"text"},
      "blocks": [{"id":"text-1","type":"text","content":"본문"}]
    }
  ],
  "assets": []
}
```

장 ID는 덱 안에서, 블록 ID는 장 안에서 고유해야 한다. 제목이나 순서가 바뀌어도 ID를 유지한다. 그림은 assets의 id를 assetId로 가리킨다. path는 해당 원본 디렉터리를 기준으로 하며 sha256에는 파일 바이트의 SHA-256을 기록한다. 파일을 변경했다면 변경 내용을 검토하고 명세의 해시를 갱신한 뒤 다시 승인한다.

HTML은 text, cover, split, wide, table, comparison을 지원한다. 그림이 있는 split은 그림 블록을 먼저 두고 방향과 너비 비율을 지정한다. 표 rows는 문자열의 이차원 배열이다. 열 경계는 탭, 행 경계는 줄바꿈이다. 복합 구조는 검토 화면에서 본문 편집을 잠그고 원본 블록을 보존한다. list, equation, chart, citation, custom은 명세에 보관할 수 있지만 현재 자동 배포 검증에서는 미확인으로 처리한다. designSystem의 id와 version은 변경 추적용이며 실제 스타일 규칙 검사는 별도 단계다.

시안 검토용 JSON의 pages와 덱 명세의 slides는 용도가 다르다. --import에는 검토 화면에서 저장한 HTML 또는 편집 JSON을 전달한다. deck.json은 직접 편집하거나 새 기획을 적용할 때 사용한다.

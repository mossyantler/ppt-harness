# PPT Harness

한국어 발표 자료를 기획하고 [open-slide](https://github.com/open-slide/open-slide) 덱을 검증하는 도구다. [Presenton](https://github.com/presenton/presenton)은 배치 시안을 비교할 때만 사용한다.

```powershell
npm ci
npm run dev
```

예제에는 W49 형식의 최소 React 덱과 W51 형식의 별도 기획 양식이 있다. 두 예제는 독립적으로 실행된다. 개인 덱과 원본 자료, 출력물은 기본적으로 Git에서 제외한다. 예제 폴더에는 개인 자료를 넣지 않는다.

## 하네스 사용법

Node.js 24와 저장소의 잠금 파일을 사용한다. Windows에서 전체 화면 검사는 Edge, 출력물 검사는 Python 3.10 이상과 PyMuPDF를 사용한다. PowerPoint와 Presenton은 선택 사항이다.

```powershell
node harness/doctor.mjs
node harness/plan.mjs weekly-2026-w51
node harness/preview.mjs weekly-2026-w51 --presenton
node harness/validate.mjs --all
node harness/validate.mjs weekly-2026-w49 --full
node --test harness/checks/*.test.mjs
```

### 기획과 시안 선택

- `plan.mjs`는 활동과 기획의 일치 여부를 검사하고 `.artifacts/<id>/drafts/<hash>/` 아래에 deck.json과 편집 가능한 HTML을 만든다. 기획은 sources, 실제 덱은 slides에서 관리한다. 생성한 JSON으로 TSX를 덮어쓰지 않는다.
- `preview.mjs`는 [Presenton](integrations/presenton/README.md)에 두 개의 시안을 새로 저장한다. 배치는 로컬 규칙으로 정한다. 텍스트와 그림을 그대로 전달하고 저장한 UI와 대조한다. 지원되는 후보가 없는 장은 두 시안이 같을 수 있다. API 사용이 불가능해도 compare 폴더의 HTML에서 배치를 바꿀 수 있다.
- 그림이 있는 장은 좌측, 우측, 전폭 배치를 비교한다. 본문 두 줄은 비교 배치로, 탭으로 열을 구분한 여러 줄은 표로 바꿀 수 있다. 비교와 표는 별도 핵심 메시지 칸을 비운다. 외부 편집기에서 수정한 내용을 회수하려면 로컬 검토 화면에서 선택을 반영하고 JSON이나 HTML을 저장한다.
- `node harness/plan.mjs <id> --import <파일>`은 첨부된 HTML을 실행하지 않고 원본과 대조한다. 변동이 있으면 edits 아래에 변경 목록, 기획 초안과 새 검토본을 만든다. 기존 장은 고유 ID를 보존하고 제외할 때는 체크를 해제한다. 고유 ID가 없는 이전 편집본은 수동으로 대조한다.
- `--apply`는 같은 검사를 거쳐 원본을 백업하고 변경된 기획을 검토 대기로 저장한다. 활동 분류, 추가 장의 근거와 논문 연결은 직접 검토한다. 승인받은 검토본만 layout_status를 confirmed로 바꾸고 approved_hash를 기록한다. `node harness/checks/brief.mjs <id>` 통과 후 제작한다.

### 검사 결과

정적 검사는 페이지와 노트, 자산, 문체를 확인한다. 전체 검사는 로컬 개발 서버에서 덱 코드를 실행하므로 신뢰하는 덱에 사용한다. 페이지별 PNG, 문제 영역, HTML과 JSON 보고서를 `.artifacts/<id>/validation/static` 또는 `full`에 저장한다. 같은 종류의 검사는 결과를 갱신한다. 승인한 full 폴더를 같은 위치의 baseline으로 복사하면 다음 검사에서 이미지 변경을 표시한다.

출력물은 output/<id>에서 PDF와 PPTX별로 최근 수정 파일을 선택한다. Windows에서 신뢰하는 PPTX를 직접 열어 비교하려면 `$env:CHECK_POWERPOINT='1'`을 설정한 뒤 전체 검사를 실행한다. PowerPoint에서 이미 열어 둔 덱은 닫지 않는다. `$env:RENDER_EDGE_TEST='1'`을 설정하면 합성 오류를 실제 브라우저에서 시험한다.

종료 코드 0은 실행한 검사에서 오류가 없다는 뜻이다. WARNING과 REVIEW는 보고서에서 따로 확인한다. 1은 오류, 2는 호출 오류, 3은 필수 검사를 실행하지 못했거나 요청한 서비스가 준비되지 않은 경우다. 화면 차이, 글자 크기, 그림 해상도와 겹침은 검토를 돕는 추정치다. 그림 안의 축과 범례, 연구 결론, 표의 의미와 문장의 정확성은 사람이 확인한다.

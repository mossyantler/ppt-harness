# PPT Harness

발표 기획, HTML 검토, 사용자 승인과 [open-slide](https://github.com/open-slide/open-slide) 결과물 검증을 연결한다. [Presenton](integrations/presenton/README.md)은 선택적으로 로컬 시안을 비교할 때 사용한다. 일반 발표와 주간 보고를 별도의 프로필로 관리한다.

## 시작하기

Node.js 24에서 잠금 파일을 사용한다. Windows 전체 화면 검사는 Edge, PDF 검사는 Python 3.10 이상과 PyMuPDF를 사용한다. 실제 PowerPoint 화면 대조에는 Windows PowerPoint가 필요하다.

```powershell
npm ci
node harness/cli.mjs init seminar-demo --profile generic --title "연구 발표"
node harness/cli.mjs plan seminar-demo
node harness/cli.mjs preview seminar-demo --local
node harness/cli.mjs status seminar-demo --json
```

init은 기획 원본을 생성한다. React 소스를 자동으로 만들거나 수정하지 않는다. plan이 출력한 HTML에서 배치와 문구를 검토하고 편집한 파일을 저장한다. 첨부 HTML을 가져올 때에는 내장 JSON만 읽는다.

```powershell
node harness/cli.mjs plan seminar-demo --import .\edited.html
node harness/cli.mjs plan seminar-demo --apply .\edited.html
node harness/cli.mjs diff seminar-demo
```

--import는 변경 사항을 별도 폴더에 기록한다. --apply는 백업 후 원본을 갱신한다. 사용자가 새 검토본을 승인한 뒤에만 아래 첫 명령의 자리표시자를 검토한 명세의 hash로 바꾼다. 실제 슬라이드와 [매핑](docs/mapping.md)을 작성한 뒤 검사한다.

```powershell
node harness/cli.mjs approve seminar-demo --confirm <hash>
node harness/cli.mjs validate seminar-demo --mode review
node harness/cli.mjs validate seminar-demo --mode release
node harness/cli.mjs report seminar-demo --full --json
```

출력물도 검사하려면 --formats pdf,pptx를 추가한다. 출력 승인 후 `node harness/cli.mjs release seminar-demo --confirm <runId>`로 재검증하고 승인 이력을 남긴다. release 명령 자체가 파일을 내보내지는 않는다.

## 예제와 호환 명령

별도의 일반 덱 예제는 [generic-basic](harness/fixtures/generic-basic)에 있다. 비어 있는 실습 경로에서만 다음 명령을 실행한다.

```powershell
node harness/cli.mjs init generic-basic --title Example
if (!(Test-Path slides/generic-basic)) { Copy-Item harness/fixtures/generic-basic slides -Recurse }
node harness/cli.mjs plan generic-basic
node harness/cli.mjs validate generic-basic --mode review
```

기본 체크아웃의 W49 React 예제와 W51 기획 예제는 서로 독립적이다. 주간 보고에서 활동과 내용 선택을 먼저 확인한다. 기존 명령도 사용할 수 있다.

```powershell
node harness/doctor.mjs
node harness/plan.mjs weekly-2026-w51
node harness/preview.mjs weekly-2026-w51 --presenton
node harness/validate.mjs --all
node harness/validate.mjs weekly-2026-w49 --full
node --test harness/checks/*.test.mjs
```

개인 자료는 예제 폴더에 넣지 않는다. 출력물 없는 예제에서 --full은 생략 항목을 보고한다. 종료 코드는 0이 해당 모드 통과, 1이 오류, 2가 잘못된 호출이나 설정, 3이 필수 환경 또는 출력물 미비다. PowerShell에서 `$env:RENDER_EDGE_TEST='1'`을 설정하면 실제 브라우저 테스트를 포함한다. `$env:CHECK_POWERPOINT='1'`은 신뢰하는 PPTX를 직접 열어 비교할 때만 사용한다.

검사 보고서는 .artifacts/<id>/validation/static 또는 full 아래에 만든다. 승인한 full을 인접한 baseline 디렉터리로 복사하면 이후 화면 변경을 표시한다. 그림 내부의 글자, 연구 결론, 외부 파일의 전체 수치 일치 여부는 사람이 확인한다.

## 개발 문서

- [구조와 검사 모드](docs/architecture.md)
- [발표 프로필](docs/profiles.md)
- [Deck Spec 1.0](docs/deck-spec.md)
- [React와 Slide Map](docs/mapping.md)
- [승인 및 변경 기록](docs/approval.md)
- [기존 덱 이전](docs/migration.md)

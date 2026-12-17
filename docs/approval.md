# 기획 승인과 출력 승인

승인은 사용자가 검토한 명세의 전체 hash를 명시할 때 기록한다. hash는 정렬된 JSON의 SHA-256이다. HTML의 reviewHash는 편집 충돌을 확인하는 값이며 주간 보고의 경우 승인 명령에 사용하는 hash와 다를 수 있다.

1. plan이 만든 HTML을 검토한다. 로컬 저장은 승인에 해당하지 않는다.
2. 편집 후 --import로 차이를 확인한다. --apply로 반영한 뒤 새 검토본에서 시작한다. 적용 전에는 단계별 편집본을 다시 가져올 수 있다.
3. 검토한 명세에 명시적으로 동의한 경우에만 approve에 전체 hash를 넘긴다. 기록은 sources/<id>/approvals에 순번별로 저장한다.
4. 실제 React 소스와 slide-map.json을 작성한 뒤 validate --mode release를 실행한다. 결과가 통과하면 runId가 표시된다.
5. 해당 실행의 출력 승인이 있을 때만 release 명령에 runId를 넘긴다. 이 명령은 같은 조건으로 검사를 다시 실행하고 sources/<id>/releases에 확인 기록을 남긴다. 파일 생성·외부 전송·배포는 수행하지 않는다.

status는 현재 원본과 최근 검사 보고서에서 draft, review_pending, approved, implemented, review_required, validated, released를 계산한다. 같은 경로의 full 보고서가 갱신되면 최신 검사 기준으로 상태를 다시 판정한다. 승인 이력은 유지한다. diff는 마지막 승인 명세와 현재 명세의 변경 목록을 보여준다. 실제 React 변경은 validate로 확인한다.

변경된 범위는 content, layout, assets, notes, profile, metadata로 구분한다. 명세가 바뀌면 변경 범위를 확인한 뒤 새 명세 전체에 대한 승인이 필요하다. 단순 코드 서식 변경은 명세 승인을 유지하며 배포 전 재검사한다. 기록은 로컬 변경 추적용이며 전자서명이나 사용자 인증을 제공하지 않는다. 하네스 외부에서 실행하는 내보내기를 제한하지 않는다.

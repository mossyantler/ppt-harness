# 발표 프로필

프로필은 CLI의 --profile, 저장된 deck.json의 profile, 주간 보고 ID, 설정의 defaultProfile 순서로 결정한다. 명시한 프로필과 이미 저장한 명세가 충돌하면 중단한다. 기존 승인 기록을 다른 프로필로 재사용할 수 없다.

- generic은 소문자 영숫자와 하이픈으로 이루어진 덱 ID를 받는다. 표지와 요약을 강제하지 않는다. init은 한 장짜리 편집 가능한 명세를 만들고 TSX는 생성하지 않는다.
- weekly는 weekly-YYYY-wNN 형식과 주차 01~53을 사용한다. init은 활동과 기획 초안을 만든다. 내용을 검토한 뒤 brief.md의 status를 confirmed로 바꾼다. layout_status는 별도로 관리하며, 새 승인 기록은 approvals에 저장한다. 검토·배포 시 첫 장은 Cover, 두 번째 장은 Summary 또는 Tasks로 작성한다.

프로필 모듈은 sourceName, initialize(id, dir, title), parseSource(id, dir), stage(plan, edit)를 제공한다. parseSource는 spec, layout, hash, dir, file, original을 반환한다. stage는 변경이 있으면 spec, text, layout을 반환한다. inspectStyle, checkStructure, validateDeck으로 추가 규칙을 제공할 수 있다. 새 모듈은 profiles/registry.mjs의 profiles에 등록한다. 공통 스키마에 없는 요소는 규격과 검사기를 함께 확장해야 한다.

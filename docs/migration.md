# 기존 프로젝트 이전

기존 주간 보고는 activity.md와 brief.md를 유지한다. 첫 편집본을 적용하기 전에는 원본을 바꾸지 않는다. 이전 버전에서 고유 ID 없이 만들었거나 다른 ID 규칙을 사용한 HTML은 새로 생성하고 필요한 수정 사항을 대조한다. 첫 적용 전에는 장 ID를 덱과 순서에서 파생하므로 Markdown 표의 행을 직접 이동하지 않는다. 첫 편집 적용 시 page_meta에 ID가 저장된다.

기존 승인 해시는 brief 검사에서 유지한다. 새로운 release 검사에는 공통 명세의 승인 스냅샷과 Slide Map이 필요하다. 명세에 맞춰 실제 JSX에 [검사 속성](mapping.md)을 추가한다. 기존 덱을 보존한 채 정적 검사만 하려면 draft 모드를 사용한다.

일반 덱에 기존 brief.md가 있으면 init에서 그 파일의 해시를 기록한다. 내용은 자동으로 변환하지 않는다. deck.json에 내용을 옮기고 원문과 대조한다. 원문이 이후 바뀌면 SOURCE_CONFLICT를 보고한다. 원문 변경을 검토한 뒤 sourceHash를 최신 파일의 SHA-256으로 수정한다.

```powershell
(Get-FileHash -Algorithm SHA256 sources/seminar-demo/brief.md).Hash.ToLowerInvariant()
```

원본, 개인 자산, 승인 기록과 출력물은 기본적으로 Git에서 제외한다. 별도 프로젝트에서 실제 원본의 버전 관리를 원하면 공개 범위를 검토하고 자체 .gitignore를 설정한다.

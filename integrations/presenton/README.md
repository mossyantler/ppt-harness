# Presenton 로컬 시안

저장소 루트에서 Docker Compose가 준비된 경우에만 다음 명령을 실행한다.

```powershell
docker compose -f integrations/presenton/compose.yaml up -d
```

브라우저에서 [로컬 편집기](http://127.0.0.1:5001)를 열어 계정을 설정한다. Admin → API keys에서 발급한 키를 현재 프로세스 환경 변수 `PRESENTON_API_KEY`에만 제공한다. 키를 저장소에 기록하지 않는다. 포트를 바꾸면 Compose와 하네스에 같은 `PRESENTON_PORT`를 지정한다. 편집기에는 키 소유자 계정으로 로그인한다.

```powershell
node --input-type=module -e "import {probe} from './harness/adapters/presenton/index.mjs'; console.log(await probe())"
node --test harness/checks/presenton.test.mjs
docker compose -f integrations/presenton/compose.yaml stop
```

probe는 OpenAPI 명세와 템플릿 목록을 읽는다. 쓰기 권한은 실제 시안을 만들 때 확인된다. createPreview는 최대 50장을 새 빈 덱에 저장하고 다시 읽어 순서와 UI를 비교한다. 실패 후 불완전한 덱이 남을 수 있다. 재시도하면 새 덱을 만든다. 편집 링크에는 인증 정보를 넣지 않는다.

어댑터는 127.0.0.1에만 연결하고 AI 생성이나 외부 이미지 조회를 호출하지 않는다. Compose는 익명 추적을 끄고 로컬 Ollama 주소를 지정하며 /app_data를 명명된 볼륨에 보존한다. 컨테이너 자체의 외부 통신을 차단하는 구성은 아니다. 초기 시험은 합성 자료로 진행한다. 화면에서 한글 글꼴과 긴 문장의 잘림, 그림 표시를 확인한다.

## 호환성 근거

- [API 소스](https://github.com/presenton/presenton/blob/259ee3ad22195eb51f95b8ccb72d783457c14a4a/servers/fastapi/api/v1/ppt/endpoints/presentation.py)에서 create/blank, update, ID 조회와 편집 URL을 확인했다.
- [기본 템플릿](https://github.com/presenton/presenton/blob/259ee3ad22195eb51f95b8ccb72d783457c14a4a/templates/general/template.json)의 V2 요소 구조를 사용한다.
- Compose 이미지 해시는 GHCR의 latest 매니페스트를 digest로 다시 조회해 확인했다. 이미지와 위 커밋의 일치 여부는 확인하지 못했다. 이미지를 교체할 때는 probe와 합성 시안 저장 및 브라우저 확인을 반복한다.

WSL Ubuntu에 Docker Engine을 설치한 경우 Windows 저장소 루트에서 다음 명령을 사용한다.

```powershell
wsl -d Ubuntu -u root -e docker compose -f integrations/presenton/compose.yaml up -d
node harness/doctor.mjs
```

HTTP 428은 관리자 초기 설정이 필요함을 뜻한다. 인증에 사용할 키는 PowerShell 7에서 `$env:PRESENTON_API_KEY = Read-Host -MaskInput`으로 입력한다. 검토 후 `$env:PRESENTON_API_KEY = $null`로 현재 셸의 값을 비운다.

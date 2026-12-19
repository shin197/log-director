# 데이터 모델 및 불변 조건

타입의 최종 기준은 `src/core.ts`입니다. 문서와 코드가 다르면 코드를 확인하고 문서를 갱신하세요.

## 프로젝트

```ts
Project = {
  format: 'log-director'; // 저장 형식 식별자 (구버전 'log-studio' 불러오기 호환 허용)
  version: 1;
  title: string;
  original: { name: string; raw: string } | null;
  blocks: Block[];
  characters?: Character[];
  scenes?: Scene[];
  sections?: Section[];
  styles?: ProjectStyles;
  display?: DisplaySettings;
  expressions?: { speaker: string; iconUrl: string; name: string }[];
}
```

`Scene`은 시작 `messageId`만 저장하며 다음 장면 직전까지를 범위로 가집니다. `Section`(서브장면)은 `{id, name, startMessageId, endMessageId, collapsed?}` 구조로 **단일 장면 안에 속하는 서로 겹치지 않는 연속 구간**을 정의하며, 타임라인에서 접어둔 상태(`collapsed: true`)도 프로젝트 JSON에 함께 저장됩니다. 장면이 삭제되어 소속 장면이 없어지면 섹션도 제거되며, 섹션 양 끝 메시지가 삭제되면 남은 내부 메시지로 구간이 수축(모두 삭제되면 제거)됩니다.

`expressions`는 이전 형식의 호환용 필드입니다. 새 표정 정보는 characters의 faces에 저장합니다. 버전 1에서 선택 필드를 추가해 왔으므로 호환 처리는 이름만 보고 추정하지 말고 실제 필드 존재 여부를 검사합니다.

## 메시지와 캐릭터

Block에는 id, 선택적인 characterId/sourceIndex/speaker, text, diceResult, 선택적인 color/iconUrl/timestamp/channel/sourceType/nodeType/nodeData가 있습니다. `blocks` 배열 순서가 편집 순서입니다. sourceIndex는 원본 messages 배열의 위치이며 재정렬해도 바꾸지 않습니다. `nodeType`이 생략되거나 `'message'`이면 일반·시스템 메시지이며, `'image'`(이미지 URL·크기·캡션), `'divider'`(종류[없음·실선·점선·촘촘한 점선·이중선·장식·인용구·대괄호]·문구·여백[px/%(`vh`)] 및 선택적 개별 색상·배치 위치 예외) 특수 노드를 지원합니다(구버전 `'spacer'` 노드는 `'divider'`의 `'none'` 스타일로 자동 마이그레이션). 구분선 노드의 색상과 여백 내 기본 배치 위치(상단/중단/하단)는 전역 스타일(`dividerNodeColor` → 미지정 시 `dividerColor`, `dividerNodePosition`)을 따르며, 개별 편집 시에만 예외 오버라이드할 수 있습니다. 특수 노드의 이미지 URL도 내부 이미지 풀(`images`) 참조와 Base64 변환 대상에 포함되며, 연속 병합 대상에서는 제외됩니다.

Character는 `{id,name,iconUrl,color,faces:[{name,iconUrl}]}`입니다. 색상은 #RRGGBB, 표정 이름 기본값은 빈 문자열입니다. 일반 캐릭터 ID는 UUID입니다. faces에는 별도의 ID가 없으므로 URL 변경과 삭제 처리를 주의하세요.

메시지는 캐릭터 ID와 함께 표시 이름·색상·이미지 값을 저장합니다. 캐릭터 이름·색상 변경은 ID가 일치하는 블록에 동기화합니다. 메시지 이미지는 개별 표정을 유지합니다. 캐릭터 기본 표정 변경은 기존 모든 메시지의 표정을 교체하지 않습니다. 표정 URL 수정은 해당 캐릭터에서 이전 URL을 사용하는 메시지에 반영합니다.

## 기본 테마

`styles.global.baseTheme`은 `ccfolia` 또는 `log-director`입니다. 생략하면 코코포리아를 사용합니다. 프로젝트와 스타일 설정 파일 모두 기존 버전 1을 유지합니다.

## 인라인 서식

선택 속성 `diceFormats`는 `inlineFormats`와 같은 구조를 사용하며 범위는 `diceResult`의 UTF-16 위치를 기준으로 합니다. 완성 로그 JSON에서는 두 속성 모두 서식 포함 옵션을 따릅니다.

일반·시스템 메시지의 선택 필드 `inlineFormats`는 `{type, start, end, value?}` 배열입니다. `text`의 UTF-16 위치로 시작 포함, 끝 제외 범위를 기록합니다. 색상과 형광펜은 #RRGGBB, 루비는 읽는 글자를 value에 저장합니다. HTML 문자열은 저장하지 않습니다. 버전 1의 기존 파일에서 필드가 없으면 일반 텍스트로 처리합니다.

`src/inline.ts`가 유효성 검증, 범위 이동, 치환, HTML·Markdown 변환을 담당합니다. `src/richDocument.ts`는 ProseMirror 문서와 저장 형식 사이를 변환합니다. 완성 로그 JSON의 서식 포함 옵션은 기본적으로 꺼져 있습니다.

## 시스템

- 고정 ID: `builtin:system`.
- 내장 항목의 선택 속성 `systemBadge`에 표시 문구를 저장합니다. 기본값은 `SYSTEM`이며 빈 값이나 기본값은 생략합니다. 화자 이름과 완성 로그 JSON에는 사용하지 않습니다.
- 표시 이름은 ‘시스템 메시지’입니다. 내장 항목의 ID는 유지하며 일반 캐릭터 이름의 중복 검사와 화자 이름 자동 연결에서 제외합니다.
- TXT에서 실제 시스템 메시지의 헤더는 `system`입니다. 일반 화자 이름이 `system`이거나 그 앞에 역슬래시만 붙은 경우 역슬래시를 하나 추가하고, 가져올 때 하나를 제거합니다.
- 메시지는 characterId가 고정 ID, sourceType이 system입니다.
- speaker는 **키 자체가 없어야 합니다**. null을 새로 저장하지 않습니다.
- 화면에서 이름·이미지 숨김. JSON 출력에서도 speaker/color/iconUrl 제거.
- 기존 null 화자 시스템 메시지는 로딩 시 키 없는 형태로 정규화합니다.
- `asSystemMessage`, `ensureSystemCharacter`, `inheritCharacter`를 통해 일관성을 유지합니다.

## 가져오기와 보존

`parse`는 원본 JSON 또는 프로젝트 JSON을 판별합니다. 원본은 같은 화자 이름으로 캐릭터를 생성합니다. 이미 characters가 있는 프로젝트는 ID를 유지하고, 없는 기존 프로젝트는 마이그레이션합니다. 원본에 없는 플레이어 정체성을 추정하지 않습니다.

빈 본문에도 판정이 있을 수 있습니다. diceResult와 roll.result는 같다고 가정하지 마세요. roll은 공통 블록에 별도 저장하지 않고 원본에서 참조합니다.

원본 raw 문자열은 모든 편집에서 유지합니다. 현재 구조는 원본 바이트 아카이브가 아니며 File.text()의 BOM 처리 등으로 바이트 동일성은 보장하지 않습니다.

## 내보내기

`exportLog`는 블록 순서를 따릅니다. JSON은 원본 레코드의 추가 필드를 먼저 보존하고 편집 필드로 덮어씁니다. 판정 결과가 원본과 다르면 오래된 roll을 제거합니다. 시각이 바뀌면 오래된 createdAt을 제거합니다. 시스템 전환 시 이전 일반 화자 정보가 남지 않도록 명시적으로 삭제합니다.

HTML은 텍스트를 이스케이프하고 이미지 URL/색상 사용을 제한합니다. 미리보기는 sandbox iframe입니다. 입력 로그의 HTML 문자열을 실행 가능한 마크업으로 삽입하지 마세요.

## 이력

App의 past/future 배열이 프로젝트 스냅샷을 관리합니다. 새 편집은 future를 비우고 최근 100단계까지만 유지합니다. 원본 객체를 직접 변경하지 말고 새 배열·객체를 만들고 commit을 호출하세요. 여러 메시지에 대한 일괄 작업은 한 번의 commit으로 적용해야 한 번에 취소됩니다.

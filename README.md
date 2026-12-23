# Sistema RPG — Owlbear Rodeo 2.5.0

Extensão de Sistema RPG inspirada em interfaces de anime/manhwa.

## Recursos
- Central do Mestre e central do jogador com ficha completa.
- HUD holográfica dos participantes com janelas e pop-ups em tempo real.
- Pop-ups de notificação no estilo "Sistema" de manhwa / Solo Leveling, com entrada animada, varredura e barra de tempo.
- **2.4.3** — o mesmo card `.sys-*` desenha notificações, janelas do mestre e a ficha (badge em losango, kicker “SISTEMA · …”, título, corpo e, só nos avisos, barra de tempo); a cor muda por tema/tipo/cor personalizada através das variáveis `--accent`/`--panel-*`, sem CSS novo por janela.
- Botão **STATUS** na barra de ferramentas do Owlbear e janela interativa da ficha (`status.html`).
- Fichas **permanentes** na tela do jogador: não expiram por tempo, só quando o jogador fecha ou o mestre reenvia.
- Batimento da HUD: se a camada visual cair, ela é reaberta automaticamente; notificações enviadas nesse intervalo ficam na fila e aparecem ao voltar.
- Fichas com seis atributos, 18 perícias, PV, PE, Mana, três ocupações, classe, EXP e pontos de atributo.
- Progressão administrada pelo Mestre: concessão de EXP e ajuste de nível.
- Missões, conquistas, condições, inventário e histórico.
- HUD em camada click-through: `disablePointerEvents: true` é intencional para não bloquear o tabuleiro.

## Estrutura
- `index.html` → `src/admin/main.ts`: central administrativa (popover da extensão).
- `background.html` → `src/background.ts`: abre a HUD, registra o botão STATUS e mantém o batimento.
- `hud.html` → `src/hud/main.ts`: camada visual sobre o tabuleiro (somente leitura).
- `status.html` → `src/status/main.ts`: ficha interativa do jogador.
- **2.5.0** — seletor de participantes dentro do formulário (missões), inicialização que sobrevive ao timeout
  do SDK (`OBR_PLAYER_GET_ROLE`), leitura de metadados com novas tentativas e fechamento da janela de ficha em
  duas vias (modal + processo de fundo).
- `src/shared/*`: contrato de dados, sala, aberturas de janela, formatação e notificações.

## Desenvolvimento
- `npm install`
- `npm run check` (valida o manifest e o TypeScript)
- `npm run build`

### Validação do manifest
`npm run check:manifest` confere os limites do Owlbear (descrição ≤ 128 caracteres, campos obrigatórios, versão semver e coerência com o `package.json`) e roda automaticamente em `check` e `build`.
Na 2.4.1 a descrição foi para 133 caracteres e o Owlbear passou a recusar a extensão (“Unable to load extension”); com essa trava o build falha antes de publicar.

## Publicação
Conecte o repositório ao Vercel. O `vercel.json` define `npm run build` e `dist`.
Cadastre no Owlbear a URL pública do `manifest.json` (na raiz publicada, `/manifest.json`).

## Documentação técnica
- `LOGICA-DAS-CORRECOES.md`: arquitetura, lógica de cada correção e **histórico de versões**.

## Versionamento
Toda alteração publicada atualiza a versão em `package.json`, `package-lock.json`, `public/manifest.json` e `api/health.ts`, e ganha uma entrada em `LOGICA-DAS-CORRECOES.md`.
A interface lê a versão automaticamente do `package.json` (Vite `define` + `src/shared/version.ts`), então não existe número escrito à mão na tela.

## Observações
A quantidade de EXP necessária para subir de nível não é automatizada nesta versão: o Mestre concede EXP e controla o nível, evitando impor uma fórmula de progressão não definida pela campanha.
Os metadados da sala são compartilhados. A seleção de destinatários filtra a exibição da HUD, mas não deve ser tratada como mecanismo de confidencialidade.

# Sistema RPG — Owlbear Rodeo 2.2.0

Extensão de Sistema RPG inspirada em interfaces de anime/manhwa.

## Recursos
- Central do Mestre e HUD holográfica dos participantes.
- Janelas e notificações em tempo real.
- Fichas com seis atributos, 18 perícias, PV, PE, Mana, três ocupações, classe, EXP e pontos de atributo.
- Progressão administrada pelo Mestre: concessão de EXP e ajuste de nível.
- Missões, conquistas, condições, inventário e histórico.
- HUD em camada click-through: `disablePointerEvents: true` é intencional para não bloquear o tabuleiro.

## Desenvolvimento
- `npm install`
- `npm run check`
- `npm run build`

## Publicação
Conecte o repositório ao Vercel. O `vercel.json` define `npm run build` e `dist`.
Cadastre no Owlbear a URL pública do `manifest.json` (na raiz publicada, `/manifest.json`).

## Observações
A quantidade de EXP necessária para subir de nível não é automatizada nesta versão: o Mestre concede EXP e controla o nível, evitando impor uma fórmula de progressão não definida pela campanha.
Os metadados da sala são compartilhados. A seleção de destinatários filtra a exibição da HUD, mas não deve ser tratada como mecanismo de confidencialidade.

# Sistema RPG para Owlbear Rodeo

Extensão em português para gerenciar progressão e informações de campanha com uma interface holográfica inspirada em RPGs de fantasia/anime. Feita em TypeScript, Vite e Owlbear Rodeo SDK 3.1.

**Versão:** 1.0.0  
**Manifesto:** `public/manifest.json` (copiado para `dist/manifest.json` no build)  
**Licença:** não definida.

## Funcionalidades

- Interface adaptada ao papel de Mestre ou jogador: Central do Mestre e HUD individual.
- Fichas com atributos FOR, DES, CON, INT, SAB e CAR; recursos PV, PE e Mana; ocupações, perícias D&D 5e, nível, XP, proficiência, esquiva e redução de dano.
- Gerenciamento de personagens, missões, janelas/notificações, itens, classes/habilidades, conquistas, crafting, pedidos e histórico pela Central do Mestre.
- HUD do jogador com status, missões, habilidades, inventário, conquistas, janelas e registro.
- Popovers de janelas holográficas, sincronização via metadados da sala/jogador e mensagens broadcast para comunicação rápida.
- Progressão de XP padrão baseada na tabela enviada: XP total para subir do nível atual N ao próximo = 100 × N². O nível máximo é 100; a curva pode ser personalizada pelo Mestre, com valores crescentes.

## Requisitos

- Node.js 20 ou superior e npm.
- Uma sala do Owlbear Rodeo e permissão de Mestre para administrar os dados compartilhados.

## Desenvolvimento e build

```bash
npm install
npm run dev
```

Para gerar os arquivos de produção:

```bash
npm run build
```

O TypeScript é verificado (`tsc --noEmit`) antes do bundle Vite. O resultado publicável é `dist/`; não edite arquivos em `dist` manualmente. Para testar localmente o bundle:

```bash
npm run preview
```

## Publicação na Vercel

Importe o repositório na Vercel usando a raiz do projeto. Configure:

- **Build command:** `npm run build`
- **Output directory:** `dist`
- **Install command:** `npm install`

Após o deploy, confirme que `https://SEU-DOMINIO/manifest.json` abre um JSON válido e que o ícone `https://SEU-DOMINIO/icon.svg` carrega. No Owlbear Rodeo, adicione a extensão usando a URL pública do manifesto. `vercel.json` define cache longo para assets versionados e revalidação para o manifesto.

## Arquitetura

- `src/obr.ts`: wrapper pequeno das APIs do SDK.
- `src/store.ts`: estado, persistência/sincronização, comandos e processamento de pedidos.
- `src/hud.ts` e `src/gm.ts`: interface do jogador e ferramentas do Mestre.
- `src/window.ts`: janela holográfica isolada em popover.
- `src/config.ts`, `src/types.ts`, `src/util.ts`: regras, tipos e utilitários.
- `src/styles.css`: identidade visual e estilos responsivos.
- `public/manifest.json`: metadados da extensão.

Os dados da campanha usam o namespace `com.sistema-rpg/metadata`; a sincronização combina metadados suportados pelo OBR com broadcast. A extensão limita o tamanho usado dos metadados de sala para manter margem em relação ao limite da plataforma. Dados privados da ficha são armazenados nos metadados do jogador; os dados compartilhados da campanha são escritos pelo Mestre.

## Testes e validação

`npm run build` valida tipos e gera o bundle. A integração real com as permissões, sincronização entre clientes, comportamento dos popovers e o carregamento do manifesto deve ser validada em uma sala Owlbear Rodeo após publicar o build; não é simulada pelo build local.

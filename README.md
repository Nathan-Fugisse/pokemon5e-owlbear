# Sistema — Owlbear Rodeo 2.0.4

Extensão reconstruída seguindo a arquitetura do projeto RPG Boss Bar 1.10.2: Owlbear Extension Manifest v1, TypeScript, Vite, SDK oficial e publicação na Vercel.

## Estrutura

- `public/manifest.json`: Manifest v1 servido na raiz do domínio.
- `background.html` + `src/background.ts`: abre a HUD flutuante automaticamente para cada cliente que carregou a extensão.
- `index.html` + `src/admin/main.ts`: painel do mestre.
- `hud.html` + `src/hud/main.ts`: camada holográfica sobre a sala.
- `src/shared/`: tipos, namespace e leitura/escrita de metadados.
- `api/health.ts`: endpoint simples para verificar o backend Vercel.
- `vercel.json`: build e saída estática `dist/`.

## Requisitos

- Node.js 20.19+ (ou 22.12+).
- Conta no GitHub e Vercel.
- Uma sala Owlbear Rodeo com a extensão habilitada.

## Desenvolvimento local

```bash
npm install
npm run dev
```

O Vite disponibiliza o Manifest em `http://localhost:5173/manifest.json`. Adicione esse endereço como extensão de desenvolvimento no Owlbear Rodeo.

## Compilação e validação

```bash
npm run check
npm run build
npm run preview
```

O resultado é gerado em `dist/`. Confirme que `dist/manifest.json`, `dist/background.html`, `dist/index.html` e `dist/hud.html` existem.

## Publicação na Vercel

1. Envie a pasta do projeto para um repositório GitHub.
2. Importe o repositório na Vercel.
3. Use `npm run build` como Build Command e `dist` como Output Directory (o `vercel.json` já define esses valores).
4. Depois do deploy, abra `https://SEU-DOMINIO/manifest.json` e confirme que o JSON está acessível.
5. Adicione exatamente essa URL como extensão no Owlbear Rodeo.

O endpoint `https://SEU-DOMINIO/api/health` deve retornar o estado da API (versão 2.0.4).

## Funcionalidades incluídas

- Painel de mestre com verificação de papel GM.
- Criação, edição e exclusão de janelas.
- Categorias, cinco temas de cor, dificuldade e prazo.
- Destinatários: todos ou seleção de jogadores conectados.
- HUD flutuante aberta automaticamente pelo background, com opção manual para reabrir.
- Janelas holográficas interativas: arrastar, minimizar e fechar quando permitido. As áreas transparentes permanecem click-through para preservar a interação com o tabuleiro.
- Notificações rápidas por Broadcast API.
- Sincronização das janelas por metadados da sala.
- Endpoint de saúde da implantação Vercel.

## Limitações de privacidade e persistência

**A seleção individual desta versão NÃO é privada.** O estado das janelas é salvo em metadados compartilhados da sala. O filtro de destinatários controla apenas a renderização na HUD; participantes tecnicamente podem inspecionar os metadados. Não use para pistas secretas, mensagens confidenciais ou dados pessoais.

A API Vercel desta versão é apenas um endpoint de saúde. Entrega privada real requer autenticação verificável dos participantes e um banco de dados (por exemplo, Neon) com autorização por sala/jogador. Isso não foi simulado nem declarado como pronto.

Os metadados de sala são limitados; o app limita o estado a 30 janelas e 12 KB serializados para evitar ultrapassar o limite com facilidade. Notificações broadcast são efêmeras e não ficam no histórico.

## Observações técnicas

- Manifest v1: `action.popover` é uma string (`"/"`), não um objeto.
- Os caminhos do Manifest e dos recursos usam caminhos absolutos a partir da raiz do domínio, apropriados para deploy na Vercel.
- A HUD usa `OBR.modal.open` em tela cheia, com eventos habilitados no iframe e `pointer-events` controlado por elemento: somente as janelas capturam interação; áreas transparentes continuam permitindo cliques no tabuleiro.
- Cada participante publica o nome do perfil em metadados próprios; o painel do mestre usa esses nomes para identificar os participantes conectados.
- A HUD não é um recurso secreto: como overlay de interface, os jogadores podem interagir com suas janelas; fechar e minimizar afetam apenas a visualização local, sem alterar os dados compartilhados.

## Próximas etapas recomendadas

1. Testar o overlay em uma sala real com mestre e pelo menos dois jogadores.
2. Adicionar grupos nomeados e modelos reutilizáveis.
3. Implementar autenticação e entrega privada com banco de dados antes de oferecer mensagens secretas.
4. Adicionar histórico de notificações e controle de HUD por jogador.

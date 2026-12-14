# RetroPlay — MVP

Base da plataforma de jogos retrô multiplayer pelo navegador.

## O que funciona
- Interface responsiva em português.
- Criar sala com código de seis caracteres.
- Entrar por código ou link `?sala=CODIGO`.
- Lista de jogadores atualizada em tempo real.
- Até quatro participantes e identificação do anfitrião.
- Encerramento da sala quando o anfitrião sai.
- **Upload da ROM de Nintendo 64 pelo anfitrião** (`.z64`, `.n64`, `.v64`).
- Progresso de envio e aviso de jogo disponível para todos na sala.
- Arquivo gravado em disco no servidor, em streaming, sem carregar o arquivo inteiro na memória.
- Limite de 128 MB por arquivo; somente o anfitrião da sala pode enviar ou substituir a ROM.
- Arquivo temporário e ROM da sala são apagados quando a sala é encerrada.
- Emulador EmulatorJS isolado em uma página/iframe própria para evitar conflito com React.
- Servidor de ROM com suporte a requisições HTTP Range, necessário para clientes que buscam partes do arquivo.
- Inicialização do N64 sem multithreading/SharedArrayBuffer obrigatório, para funcionar em desenvolvimento local sem cabeçalhos de isolamento cross-origin.
- Página **Logs do jogo**, acessível somente pelo anfitrião, com erros JavaScript, console, falhas de rede, XHR, respostas HTTP e carregamento de recursos. A página de logs não desmonta o emulador ao ser aberta.
- Controles locais e comandos recebidos por Socket.IO são encaminhados ao emulador do anfitrião.
- Layout da sala ocupa a tela inteira, com overlay lateral de controles.

## O que ainda NÃO está implementado
- Exibição do jogo para os convidados (transmissão de áudio/vídeo via WebRTC).
- Execução de uma sessão independente por convidado.
- Persistência de contas e biblioteca.

A ROM fica no servidor durante a vida da sala e é carregada pelo emulador no navegador do anfitrião. Os logs são coletados localmente no navegador do anfitrião e não são enviados aos convidados. Os convidados ainda não recebem a imagem do jogo; a transmissão WebRTC será uma etapa posterior.

## Requisitos
- Node.js 20 ou superior
- npm

## Executar
Na pasta raiz:

```bash
npm install
npm run dev
```

Abra `http://localhost:5173`. Para testar, crie uma sala em uma aba e entre como convidado em outra. O servidor de salas e upload roda em `http://localhost:3001`.

## Configurações opcionais do servidor
- `PORT`: porta do servidor (padrão `3001`).
- `CLIENT_ORIGIN`: origens permitidas separadas por vírgula (padrão `*`, adequado apenas ao desenvolvimento local).
- `UPLOAD_DIR`: diretório de armazenamento dos arquivos enviados (padrão `./uploads`, relativo à pasta de execução do servidor).

O limite de upload está definido em `MAX_ROM_BYTES` no `server/src/index.ts` (128 MB nesta versão).

## Próximas etapas
1. Capturar a saída do jogo e transmitir áudio/vídeo via WebRTC.
2. Adicionar reconexão, TURN, limites operacionais e testes de latência.
3. Adicionar persistência de contas e biblioteca.

## Nota sobre direitos autorais
O projeto não inclui jogos ou BIOS. Envie apenas arquivos de jogos que você tenha direito de utilizar. Em desenvolvimento local, o arquivo fica no disco da máquina que está executando o servidor.

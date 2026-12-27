# OpenSkydive

Assistente de voz para Windows, em português e inglês. Falas normalmente e ele responde, procura e faz coisas no PC.

*Voice assistant for Windows, in Portuguese and English. English summary below.*

## Instalar

1. Descarrega o `OpenSkyDive_Setup_<versão>.exe` mais recente na página **Releases**.
2. Abre-o. Instala só para a tua conta e cria um atalho no ambiente de trabalho.
3. Cria a tua conta neste PC e guarda o código de recuperação.
4. Escolhe a IA, cola a tua chave e carrega em Testar chave.

O instalador não tem assinatura digital, por isso o Windows pode avisar que o editor é desconhecido. Para atualizar, abre o instalador novo por cima: as chaves, as definições e as conversas ficam.

## O que faz

- Conversa por voz em português, inglês ou nas duas línguas, com palavra de ativação ou sempre a ouvir.
- Podes falar por cima da resposta. Diz o principal em voz alta e deixa os pormenores no ecrã.
- Funciona com Groq, Claude, Claude Code, Gemini, Grok, ChatGPT, ou com uma IA no próprio PC (Ollama).
- Abre e fecha programas, controla o som, clica e escreve com um cursor próprio, ou com o teu rato se escolheres isso nas definições, e usa uma janela do Chrome só dele.
- Plugins: Spotify, YouTube, tempo, notas, temporizadores, lembretes e alarmes, e plugins MCP teus.
- Segura o botão redondo para falar sem frase de ativação, ou escreve / para veres os comandos.
- Volume, brilho, capturas, bloquear e desligar o PC. Desligar, reiniciar e suspender perguntam sempre.
- Explica porque é que o PC está lento: processador, memória, disco e os programas mais pesados. Só fecha programas se lhe pedires.
- Cancelamento de ruído em três níveis; o Forte ignora filmes e vozes ao longe.
- Vozes conhecidas: aprende até cinco pessoas e, se quiseres, ignora todas as outras. Fica tudo no PC. É uma ajuda, não uma proteção.
- Modo tradutor: traduz em voz alta entre português e inglês, para falares com alguém à tua frente.
- Procura, abre e resume os teus ficheiros. Pergunta antes de enviar um documento para uma IA da internet, e nunca apaga nem muda nada de sítio sem confirmares.
- Modo Gaming: liberta memória, fica discreto e só ouve pelo atalho enquanto jogas. Ao sair, fica tudo como estava.
- Cala-se e larga o microfone quando recebes ou fazes uma chamada, e tem um botão de pausa.
- Se a IA escolhida falhar ou não houver internet, explica o que se passou e, se ligares essa opção, continua com a IA do PC.
- Conta com cofre, obrigatória: entras com email, com o Google, com o GitHub ou com o login automático, e podes levar os teus dados para outro PC num ficheiro fechado.
- Avisa quando há uma versão nova, mostra o que mudou e só a instala se carregares no botão.
- Veste-se de Natal em dezembro, de Halloween em outubro e de Páscoa na altura dela, sem mexer nas tuas cores. Podes desligar.
- Pergunta sempre antes de enviar, comprar, pagar ou apagar, e nunca escreve palavras-passe.

## Privacidade

As chaves, a memória, as notas e as conversas ficam no teu PC, cifradas com a tua conta do Windows. O que dizes é enviado para a IA que escolheres, exceto se usares a IA do PC. Para saber se estás em chamada, só vê que programas usam o microfone ou fazem som: não lê notificações nem ouve a chamada.

Se ensinares vozes à app, ela guarda só uma impressão de cada voz, cifrada neste PC, e nunca as gravações. Cada pessoa tem de aceitar antes. O reconhecimento usa o modelo ResNet34 do projeto WeSpeaker (CC-BY-4.0).

Entrar com o GitHub serve para abrir a tua conta neste PC e, à parte, para o modo deus dos temas: a app fica a saber o número e o nome da tua conta, e mais nada. Com o Google fica a saber o número, o nome e o email. Em nenhum dos casos guarda a autorização, e nenhum deles abre o cofre sozinho: quem o abre é a chave guardada neste PC. A lista de administradores (`admins.json`) é pública. Como o código é aberto, uma cópia alterada pode contornar esta verificação; por isso ela só protege temas.

Uma vez por dia, a app pergunta à página dela no GitHub se há uma versão nova, sem enviar nada sobre ti. Podes desligar isso em Definições > Geral. O diagnóstico que copias para pedir ajuda não leva chaves, conversas nem o teu nome, e só sai daqui se o colares em algum lado.

A conta com cofre é só deste PC: não há servidor, e o email que escreves não é confirmado nem enviado. Os dados são cifrados com AES-256-GCM, com uma chave ao calhas que só se abre com a palavra-passe (scrypt) ou com o código de recuperação. Com o login automático, ou com o Google ou o GitHub ligados, essa chave fica também neste PC, cifrada pelo Windows: quem usar a tua sessão do Windows consegue entrar. Se perderes todas as formas de entrar, não há forma de recuperar. O cofre protege os ficheiros com a app fechada: não protege de um programa malicioso nem de quem use o PC com a conta aberta. As sessões iniciadas no Chrome da app e os modelos de voz ficam fora do cofre.

## Desenvolvimento

Precisa de Windows e Node 22.

```
npm install
npm start
npm test
npm run dist
```

Os testes com som precisam primeiro de `node test/make-audio.js`.

## English

OpenSkydive is a Windows voice assistant for Portuguese and English. Download the latest `OpenSkyDive_Setup_<version>.exe` from **Releases**, run it, create an account on your PC (required, no server involved), pick an AI and paste your own API key. The installer is not signed, so Windows may show an unknown publisher warning. Keys, memory, notes and conversations stay on your PC, encrypted with your Windows account; what you say goes to the AI you choose.

## Avisos

O código do OpenSkydive tem a licença [MIT](LICENSE). As licenças de terceiros estão em [THIRD_PARTY_NOTICES.txt](THIRD_PARTY_NOTICES.txt). Os modelos de voz Whisper e os da IA local não vêm incluídos: só são descarregados com o teu consentimento. Projeto independente, sem ligação às empresas das IAs e dos serviços referidos.

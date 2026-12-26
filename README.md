# OpenSkydive

Assistente de voz para Windows, em português e inglês. Falas normalmente e ele responde, procura e faz coisas no PC.

*Voice assistant for Windows, in Portuguese and English. English summary below.*

## Instalar

1. Descarrega o `OpenSkyDive_Setup_<versão>.exe` mais recente na página **Releases**.
2. Abre-o. Instala só para a tua conta e cria um atalho no ambiente de trabalho.
3. Escolhe a IA, cola a tua chave e carrega em Testar chave.

O instalador não tem assinatura digital, por isso o Windows pode avisar que o editor é desconhecido. Para atualizar, abre o instalador novo por cima: as chaves, as definições e as conversas ficam.

## O que faz

- Conversa por voz em português, inglês ou nas duas línguas, com palavra de ativação ou sempre a ouvir.
- Funciona com Groq, Claude, Claude Code, Gemini, Grok, ChatGPT, ou com uma IA no próprio PC (Ollama).
- Abre e fecha programas, controla o som, clica e escreve com um cursor próprio e usa uma janela do Chrome só dele.
- Plugins: Spotify, YouTube, tempo, notas, temporizadores e plugins MCP teus.
- Pergunta sempre antes de enviar, comprar, pagar ou apagar, e nunca escreve palavras-passe.

## Privacidade

As chaves, a memória, as notas e as conversas ficam no teu PC, cifradas com a tua conta do Windows. O que dizes é enviado para a IA que escolheres, exceto se usares a IA do PC.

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

OpenSkydive is a Windows voice assistant for Portuguese and English. Download the latest `OpenSkyDive_Setup_<version>.exe` from **Releases**, run it, pick an AI and paste your own API key. The installer is not signed, so Windows may show an unknown publisher warning. Keys, memory, notes and conversations stay on your PC, encrypted with your Windows account; what you say goes to the AI you choose.

## Avisos

O código do OpenSkydive tem a licença [MIT](LICENSE). As licenças de terceiros estão em [THIRD_PARTY_NOTICES.txt](THIRD_PARTY_NOTICES.txt). Os modelos de voz Whisper e os da IA local não vêm incluídos: só são descarregados com o teu consentimento. Projeto independente, sem ligação às empresas das IAs e dos serviços referidos.

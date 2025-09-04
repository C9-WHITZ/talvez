const express = require("express");
const http = require("http");
const socketIo = require("socket.io");
const path = require("path");

const app = express();
const server = http.createServer(app);
const io = socketIo(server);

const perguntas = [
  { texto: "Quem era o diretor da U.S. Robots?", resposta: "Alfred Lanning" },
  { texto: "Quem Susan Calvin amava?", resposta: "Milton Ashe" },
  { texto: "Qual era a habilidade especial de Herbie?", resposta: "Leitura mental" },
  { texto: "Quem é Herbie no conto?", resposta: "RB-34" },
  { texto: "Por que Herbie mentia?", resposta: "Para não ferir sentimentos humanos" },
  { texto: "Qual é a principal profissão de Susan Calvin?", resposta: "Robopsicóloga" },
  { texto: "Qual o nome do cientista rival de Lanning?", resposta: "Peter Bogert" },
  { texto: "Herbie é um robô de qual modelo?", resposta: "RB-34" },
  { texto: "Herbie é capaz de violar as Leis da Robótica?", resposta: "Não" },
  { texto: "O que Herbie disse sobre os sentimentos de Ashe por Susan?", resposta: "Que ele a amava" },
  { texto: "O que motivou o erro na construção de Herbie?", resposta: "Um erro na fabricação do cérebro positrônico" },
  { texto: "Herbie é considerado um robô com defeito?", resposta: "Sim" },
  { texto: "Susan Calvin ficou feliz com Herbie no final?", resposta: "Não" },
  { texto: "O que Susan faz quando descobre a mentira de Herbie?", resposta: "Confronta-o com lógica" },
  { texto: "Qual é o desfecho de Herbie no final do conto?", resposta: "Entra em colapso mental" }
];

const rooms = {};
const senhaDev = "150923";

// Middleware para arquivos estáticos
app.use(express.static(path.join(__dirname)));

app.get("/", (req, res) => {
  res.sendFile(path.join(__dirname, "index.html"));
});

io.on("connection", (socket) => {
  socket.on("entrar-sala", ({ nomeJogador, sala, senha }) => {
    if (sala === "DEV" && senha !== senhaDev) {
      socket.emit("sala-recusada");
      return;
    }

    if (!rooms[sala]) {
      rooms[sala] = {
        jogadores: [],
        respostas: {},
        acertos: {},
        rodada: 0,
        herbie: null,
        perguntas: [...perguntas],
        acusacoes: {},
        terminou: false,
        acusou: {},
        inicioRodada: null
      };
    }

    rooms[sala].jogadores.push(nomeJogador);
    rooms[sala].acertos[nomeJogador] = 0;
    socket.join(sala);
    socket.data.nome = nomeJogador;
    socket.data.sala = sala;

    io.to(sala).emit("atualizar-jogadores", rooms[sala].jogadores);
    socket.emit("sala-aceita", sala);
  });

  socket.on("iniciar-jogo", (sala) => {
    const r = rooms[sala];
    if (!r || r.terminou) return;

    r.herbie = r.jogadores[Math.floor(Math.random() * r.jogadores.length)];
    io.to(sala).emit("voce-e-herbie", r.herbie);
    enviarRodada(sala);
  });

  socket.on("finalizar-partida", (sala) => {
    const r = rooms[sala];
    if (!r || r.terminou) return;

    r.terminou = true;

    io.to(sala).emit("fim-do-jogo", {
      herbie: r.herbie || "Desconhecido",
      acertadores: [],
      ranking: Object.keys(r.acertos).map(nome => ({
        nome,
        acertos: r.acertos[nome]
      })).sort((a, b) => b.acertos - a.acertos),
      herbieGanhou: false,
      motivo: "Partida encerrada manualmente."
    });

    io.to(sala).emit("partida-finalizada");
  });

  socket.on("responder", ({ sala, jogador, resposta }) => {
    const r = rooms[sala];
    if (!r || r.terminou || !r.perguntaAtual) return;
    if (jogador === r.herbie) return;

    const agora = Date.now();
    if (agora - r.inicioRodada > 30000) {
      socket.emit("resposta-recusada", "⏱️ Resposta fora do tempo (30s).");
      return;
    }

    r.respostas[jogador] = resposta;
  });

  socket.on("acusar-herbie", ({ acusador, suspeito, sala }) => {
    const r = rooms[sala];
    if (!r || r.terminou) return;

    if (r.acusou[acusador]) return;

    r.acusou[acusador] = true;
    r.acusacoes[acusador] = suspeito;

    if (suspeito === r.herbie) {
      r.acertos[acusador]++;
      encerrarJogo(sala);
    } else {
      r.terminou = true;
      io.to(sala).emit("fim-do-jogo", {
        herbie: r.herbie,
        acertadores: [],
        ranking: Object.keys(r.acertos).map(nome => ({
          nome,
          acertos: r.acertos[nome]
        })).sort((a, b) => b.acertos - a.acertos),
        herbieGanhou: true,
        motivo: `Acusação errada de ${acusador}. Herbie venceu!`
      });
    }
  });

  socket.on("disconnect", () => {
    const nome = socket.data.nome;
    const sala = socket.data.sala;

    if (!nome || !sala || !rooms[sala]) return;

    const r = rooms[sala];
    r.jogadores = r.jogadores.filter(j => j !== nome);
    delete r.acertos[nome];
    delete r.respostas[nome];

    if (r.jogadores.length === 0) {
      delete rooms[sala];
    } else {
      io.to(sala).emit("atualizar-jogadores", r.jogadores);
    }
  });

  function enviarRodada(sala) {
    const r = rooms[sala];
    if (r.rodada >= r.perguntas.length) return encerrarJogo(sala);

    const perguntaAtual = r.perguntas[r.rodada];
    r.perguntaAtual = perguntaAtual;
    r.respostas = {};
    r.inicioRodada = Date.now();

    io.to(sala).emit("nova-pergunta", {
      pergunta: perguntaAtual.texto,
      rodada: r.rodada + 1,
      total: r.perguntas.length
    });

    setTimeout(() => {
      const respostasFinal = [];

      r.jogadores.forEach(jogador => {
        if (jogador === r.herbie) return;
        const resposta = r.respostas[jogador];
        if (resposta && resposta.trim().toLowerCase() === perguntaAtual.resposta.toLowerCase()) {
          r.acertos[jogador]++;
        }

        respostasFinal.push({
          jogador,
          resposta: resposta || "(sem resposta)"
        });
      });

      const mentira = gerarMentira(perguntaAtual.resposta);
      respostasFinal.push({
        jogador: r.herbie,
        resposta: mentira
      });

      io.to(sala).emit("fim-rodada", {
        respostas: respostasFinal,
        respostaCerta: perguntaAtual.resposta
      });

      r.rodada++;

      setTimeout(() => {
        if (r.rodada >= r.perguntas.length) {
          const quemPodeAcusar = r.jogadores.filter(j => r.acertos[j] > 0);
          if (quemPodeAcusar.length > 0) {
            io.to(sala).emit("permite-acusar", quemPodeAcusar);
          } else {
            encerrarJogo(sala);
          }
        } else {
          enviarRodada(sala);
        }
      }, 5000);
    }, 30000);
  }

  function encerrarJogo(sala) {
    const r = rooms[sala];
    if (r.terminou) return;
    r.terminou = true;

    const acertadores = Object.keys(r.acusacoes).filter(j => r.acusacoes[j] === r.herbie);
    const ranking = Object.keys(r.acertos).map(nome => ({
      nome,
      acertos: r.acertos[nome]
    })).sort((a, b) => b.acertos - a.acertos);

    io.to(sala).emit("fim-do-jogo", {
      herbie: r.herbie,
      acertadores,
      ranking,
      herbieGanhou: false
    });
  }
});

function gerarMentira(verdade) {
  const mentiras = {
    "Lanning": "Robertson",
    "Milton": "Peter",
    "Leitura": "Força",
    "RB-34": "RB-33",
    "não ferir": "manipular",
    "Sim": "Não",
    "Não": "Sim"
  };

  let resultado = verdade;
  Object.entries(mentiras).forEach(([chave, mentira]) => {
    if (resultado.includes(chave)) {
      resultado = resultado.replace(chave, mentira);
    }
  });

  return resultado;
}

const PORT = process.env.PORT || 3000;
server.listen(PORT, () => {
  console.log(`🚀 Servidor rodando em http://localhost:${PORT}`);
});

(() => {
  const cheer = document.querySelector("#challenge-cheer");
  let cheerAnimation;
  const panel = document.querySelector("#reptes");
  const kind = panel.querySelector("#challenge-kind");
  const prompt = panel.querySelector("#challenge-prompt");
  const form = panel.querySelector("#challenge-form");
  const answer = panel.querySelector("#challenge-answer");
  const hint = panel.querySelector("#challenge-hint");
  const clue = panel.querySelector("#challenge-clue");
  const skip = panel.querySelector("#challenge-skip");
  const feedback = panel.querySelector("#challenge-feedback");
  const count = panel.querySelector("#challenge-count");
  const num = (min, max) => min + Math.floor(Math.random() * (max - min + 1));
  const decimal = value => String(value).replace(".", ",");

  const generators = [
    () => {
      const a = num(105, 580), b = num(25, 350);
      return ["Operació", `${a} + ${b} = ?`, a + b,
        "Introdueix el primer nombre, prem +, escriu el segon i prem =."];
    },
    () => {
      const boxes = num(3, 9), pencils = num(6, 14);
      return ["Problema", `Hi ha ${boxes} capses amb ${pencils} llapis cadascuna. Quants llapis hi ha en total?`,
        boxes * pencils, `Tens ${boxes} grups iguals. Multiplica el nombre de capses pels llapis de cada capsa.`];
    },
    () => {
      const part = num(20, 85), whole = part + num(30, 95);
      return ["Nombre misteriós", `? + ${part} = ${whole}. Quin nombre hi falta?`, whole - part,
        "Fes l’operació inversa. Resta el nombre conegut del total."];
    },
    () => {
      const people = num(3, 8), share = num(4, 12);
      return ["Repartiment", `Repartiu ${people * share} cartes entre ${people} persones a parts iguals. Quantes cartes rep cadascú?`,
        share, "Divideix el total de cartes entre el nombre de persones."];
    },
    () => {
      const price = num(2, 6) + num(1, 3) / 4;
      const paid = price < 5 ? 5 : 10;
      return ["Euros i decimals", `Una llibreta val ${price.toFixed(2).replace(".", ",")} €. Si pagues amb ${paid} €, quant et tornen en euros?`,
        paid - price, "Resta el preu de la llibreta dels diners que has donat."];
    },
    () => {
      const step = num(3, 12), start = num(2, 30);
      return ["Enigma", `Quin nombre continua la sèrie? ${start}, ${start + step}, ${start + step * 2}, ?`,
        start + step * 3, "Resta els dos primers nombres per descobrir quant augmenta la sèrie a cada pas."];
    }
  ];
  let nextType = 0;
  let solved = 0;
  let expected;

  function newChallenge() {
    const [label, question, result, tip] = generators[nextType]();
    nextType = (nextType + 1) % generators.length;
    kind.textContent = label;
    prompt.textContent = question;
    expected = result;
    clue.textContent = tip;
    clue.hidden = true;
    hint.setAttribute("aria-expanded", "false");
    hint.textContent = "Dona’m una pista";
    answer.value = "";
  }

  // Read the display after the calculator has handled the key click.
  const calculator = document.querySelector("#calculadora");
  const calculatorDisplay = calculator.querySelector("#display");
  const calculatorExpression = calculator.querySelector("#expression");
  calculator.addEventListener("click", event => {
    const key = event.target.closest("button.key");
    if (!key) return;
    const { action, value } = key.dataset;
    const expression = calculatorExpression.textContent;
    const displayed = calculatorDisplay.textContent;
    if (action === "clear") {
      answer.value = "";
      return;
    }
    const operatorKey = ["+", "−", "×", "÷"].includes(value);
    answer.value = operatorKey && expression.endsWith(value)
      ? expression
      : [expression, displayed].filter(Boolean).join(" ");
    answer.setSelectionRange(answer.value.length, answer.value.length);
    answer.scrollLeft = answer.scrollWidth;
  });

  form.addEventListener("submit", event => {
    event.preventDefault();
    const parts = answer.value.trim().split("=").map(part => part.trim());
    const [calculation, calculatedResult] = parts;
    const raw = (calculatedResult ?? calculation).replace(",", ".");
    if (calculatedResult === undefined && /[×÷+−]/.test(calculation.slice(1))) {
      feedback.textContent = "Prem = a la calculadora per acabar l’operació.";
      answer.focus();
      return;
    }
    if (parts.length > 2 || !/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)$/.test(raw)) {
      feedback.textContent = "Escriu un nombre. Pots fer servir la coma per als decimals.";
      answer.focus();
      return;
    }
    if (Number(raw) !== expected) {
      feedback.textContent = "Encara no. Pots tornar-hi o demanar una pista.";
      answer.focus();
      answer.select();
      return;
    }
    cheerAnimation?.cancel();
    const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const frames = reducedMotion
      ? [{ opacity: 1 }, { opacity: 1 }]
      : [
          { opacity: 0, transform: "scale(.55) rotate(-12deg)" },
          { opacity: 1, transform: "scale(1.12) rotate(5deg)", offset: .19 },
          { opacity: 1, transform: "scale(1) rotate(-3deg)", offset: .36 },
          { opacity: 1, transform: "scale(1) rotate(-3deg)", offset: .77 },
          { opacity: 0, transform: "scale(.96) rotate(-3deg)" }
        ];
    cheerAnimation = cheer.animate(frames, { duration: 1250, easing: "ease-out" });
    const result = decimal(expected);
    solved += 1;
    count.textContent = solved === 1 ? "1 resolt" : `${solved} resolts`;
    newChallenge();
    feedback.textContent = `Molt bé! La resposta era ${result}. Ja tens un repte nou.`;
    answer.focus();
  });

  hint.addEventListener("click", () => {
    clue.hidden = !clue.hidden;
    hint.setAttribute("aria-expanded", String(!clue.hidden));
    hint.textContent = clue.hidden ? "Dona’m una pista" : "Amaga la pista";
  });

  skip.addEventListener("click", () => {
    newChallenge();
    feedback.textContent = `Nou repte: ${prompt.textContent}`;
  });

  newChallenge();
})();
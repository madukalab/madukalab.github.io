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
      const first = num(18, 75), second = num(12, 49);
      return ["A la biblioteca", `Al matí s’han prestat ${first} llibres i a la tarda, ${second}. Quants llibres s’han prestat avui?`,
        first + second, "Ajunta els llibres del matí i els de la tarda."];
    },
    () => {
      const before = num(35, 90), sold = num(12, 30);
      return ["Al mercat", `En una parada hi havia ${before} pomes. N’han venut ${sold}. Quantes pomes hi queden?`,
        before - sold, "Treu les pomes venudes de les que hi havia al principi."];
    },
    () => {
      const boxes = num(3, 9), pencils = num(6, 14);
      return ["A l’aula", `Hi ha ${boxes} capses amb ${pencils} llapis cadascuna. Quants llapis hi ha en total?`,
        boxes * pencils, "Compta els llapis de totes les capses. Cada capsa en té la mateixa quantitat."];
    },
    () => {
      const people = num(3, 8), share = num(4, 12);
      return ["Un joc de cartes", `Repartiu ${people * share} cartes entre ${people} persones a parts iguals. Quantes cartes rep cadascú?`,
        share, "Divideix el total de cartes entre el nombre de persones."];
    },
    () => {
      const first = num(15, 48), second = num(12, 39);
      return ["D’excursió", `Hem caminat ${first} minuts abans d’esmorzar i ${second} minuts després. Quants minuts hem caminat en total?`,
        first + second, "Suma els minuts dels dos trams."];
    },
    () => {
      const smaller = num(14, 38), difference = num(5, 24);
      return ["El marcador", `Un equip ha fet ${smaller + difference} punts i l’altre n’ha fet ${smaller}. De quants punts ha guanyat el primer equip?`,
        difference, "Busca la diferència entre les dues puntuacions."];
    },
    () => {
      const packs = num(3, 8), price = num(4, 12);
      return ["A la papereria", `Compres ${packs} llibretes a ${price} euros cadascuna. Quant pagues en total, en euros?`,
        packs * price, "Multiplica el preu d’una llibreta pel nombre de llibretes."];
    },
    () => {
      const size = num(3, 8), groups = num(4, 12);
      return ["Fem equips", `Hi ha ${size * groups} alumnes i feu equips de ${size}. Quants equips es formen?`,
        groups, "Divideix el nombre d’alumnes pel nombre d’alumnes de cada equip."];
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
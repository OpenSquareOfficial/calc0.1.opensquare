/* =========================================================
   OPEN SQUARE — CALC 0.1
   Safe Expression Engine (Shunting-Yard + RPN Evaluator)
   No eval() | No Function() | Full DEG/RAD | Web Audio Click
   ========================================================= */

(() => {
  "use strict";

  // --- DOM References ---
  const calcEl = document.querySelector(".calculator");
  const exprDisplay = document.getElementById("expressionDisplay");
  const resultDisplay = document.getElementById("resultDisplay");
  const indShift = document.getElementById("indShift");
  const indAngle = document.getElementById("indAngle");
  const indMem = document.getElementById("indMem");
  const angleBtnLabel = document.getElementById("angleBtnLabel");
  const soundToggleBtn = document.getElementById("soundToggle");
  const soundIconOn = document.getElementById("soundIconOn");
  const soundIconOff = document.getElementById("soundIconOff");
  const shiftBtn = document.querySelector('[data-action="shift"]');

  // --- Calculator State ---
  const state = {
    expression: "",
    result: "0",
    lastAnswer: 0,
    memory: 0,
    angleMode: "DEG", // "DEG" | "RAD"
    shiftActive: false,
    soundMuted: false,
    justEvaluated: false,
    hasError: false,
  };

  // --- Audio Engine (Lightweight Web Audio Click) ---
  let audioCtx = null;

  function ensureAudioContext() {
    if (!audioCtx && (window.AudioContext || window.webkitAudioContext)) {
      const AudioContextClass = window.AudioContext || window.webkitAudioContext;
      audioCtx = new AudioContextClass();
    }
    if (audioCtx && audioCtx.state === "suspended") {
      audioCtx.resume().catch(() => {});
    }
  }

  function playClickSound() {
    if (state.soundMuted) return;
    ensureAudioContext();
    if (!audioCtx) return;

    const now = audioCtx.currentTime;
    const osc = audioCtx.createOscillator();
    const gain = audioCtx.createGain();

    osc.type = "triangle";
    osc.frequency.setValueAtTime(1150, now);
    osc.frequency.exponentialRampToValueAtTime(420, now + 0.025);

    gain.gain.setValueAtTime(0.08, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.028);

    osc.connect(gain);
    gain.connect(audioCtx.destination);
    osc.start(now);
    osc.stop(now + 0.03);
  }

  // --- Mathematical Helpers ---
  const DEG_TO_RAD = Math.PI / 180;
  const RAD_TO_DEG = 180 / Math.PI;

  function toRadians(val) {
    return state.angleMode === "DEG" ? val * DEG_TO_RAD : val;
  }

  function fromRadians(val) {
    return state.angleMode === "DEG" ? val * RAD_TO_DEG : val;
  }

  function cleanFloat(num) {
    if (!Number.isFinite(num)) {
      throw new Error("Math ERROR");
    }
    // Eliminate floating-point noise like 0.30000000000000004 or 1e-16 for sin(180°)
    if (Math.abs(num) < 1e-12) return 0;
    const rounded = Number(num.toPrecision(12));
    return rounded;
  }

  function formatNumber(num) {
    if (!Number.isFinite(num)) {
      return "Math ERROR";
    }
    const clean = cleanFloat(num);
    if (clean === 0) return "0";

    const abs = Math.abs(clean);
    if (abs >= 1e12 || abs < 1e-7) {
      return clean.toExponential(6).replace(/\.?0+e/, "e");
    }
    return String(clean);
  }

  function factorial(n) {
    if (!Number.isInteger(n) || n < 0) {
      throw new Error("Domain ERROR");
    }
    if (n > 170) {
      throw new Error("Overflow ERROR");
    }
    let res = 1;
    for (let i = 2; i <= n; i++) {
      res *= i;
    }
    return res;
  }

  function nthRoot(degree, value) {
    if (degree === 0) {
      throw new Error("Math ERROR");
    }
    if (value < 0) {
      // Allow real odd roots of negative numbers (e.g., 3√(-8) = -2)
      if (Number.isInteger(degree) && Math.abs(degree % 2) === 1) {
        return -Math.pow(-value, 1 / degree);
      }
      throw new Error("Domain ERROR");
    }
    return Math.pow(value, 1 / degree);
  }

  // --- Safe Expression Tokenizer & Shunting-Yard Evaluator ---
  const FUNCTION_NAMES = [
    "asin",
    "acos",
    "atan",
    "sinh",
    "cosh",
    "tanh",
    "sin",
    "cos",
    "tan",
    "log",
    "ln",
    "sqrt",
    "cbrt",
    "abs",
  ];

  const OPERATORS = {
    "+": { prec: 1, assoc: "L", args: 2 },
    "-": { prec: 1, assoc: "L", args: 2 },
    "×": { prec: 2, assoc: "L", args: 2 },
    "*": { prec: 2, assoc: "L", args: 2 },
    "÷": { prec: 2, assoc: "L", args: 2 },
    "/": { prec: 2, assoc: "L", args: 2 },
    "u-": { prec: 4, assoc: "R", args: 1 }, // unary minus
    "^": { prec: 5, assoc: "R", args: 2 },
    "√root": { prec: 5, assoc: "R", args: 2 }, // binary x√y
    "!": { prec: 6, assoc: "L", args: 1 }, // postfix factorial
    "%": { prec: 6, assoc: "L", args: 1 }, // postfix percent
  };

  function tokenize(rawExpr) {
    const tokens = [];
    let i = 0;
    const str = rawExpr.replace(/\s+/g, "");

    while (i < str.length) {
      const ch = str[i];

      // Numbers (including scientific notation like 1.5E-4 or 2E5)
      if ((ch >= "0" && ch <= "9") || ch === ".") {
        let numStr = "";
        let hasDot = false;
        while (i < str.length && ((str[i] >= "0" && str[i] <= "9") || str[i] === ".")) {
          if (str[i] === ".") {
            if (hasDot) throw new Error("Syntax ERROR");
            hasDot = true;
          }
          numStr += str[i++];
        }
        if (str[i] === "E" || str[i] === "e") {
          // Ensure it's scientific notation (followed by optional +/- and digits)
          let j = i + 1;
          let expPart = "E";
          if (str[j] === "+" || str[j] === "-") {
            expPart += str[j++];
          }
          let hasExpDigits = false;
          while (j < str.length && str[j] >= "0" && str[j] <= "9") {
            expPart += str[j++];
            hasExpDigits = true;
          }
          if (hasExpDigits) {
            numStr += expPart;
            i = j;
          }
        }
        const value = Number(numStr);
        if (Number.isNaN(value)) throw new Error("Syntax ERROR");
        tokens.push({ type: "number", value });
        continue;
      }

      // Constants
      if (ch === "π") {
        tokens.push({ type: "number", value: Math.PI });
        i++;
        continue;
      }
      if (str.startsWith("Ans", i)) {
        tokens.push({ type: "number", value: state.lastAnswer });
        i += 3;
        continue;
      }
      if (ch === "e") {
        tokens.push({ type: "number", value: Math.E });
        i++;
        continue;
      }

      // Custom binary root token "nrt"
      if (str.startsWith("nrt", i)) {
        tokens.push({ type: "op", value: "√root" });
        i += 3;
        continue;
      }

      // Named functions
      let matchedFn = null;
      for (const fn of FUNCTION_NAMES) {
        if (str.startsWith(fn, i)) {
          matchedFn = fn;
          break;
        }
      }
      if (matchedFn) {
        tokens.push({ type: "func", value: matchedFn });
        i += matchedFn.length;
        continue;
      }

      // Parentheses
      if (ch === "(" || ch === ")") {
        tokens.push({ type: "paren", value: ch });
        i++;
        continue;
      }

      // Standard operators (support ASCII − and Unicode −)
      const normCh = ch === "−" ? "-" : ch;
      if (OPERATORS[normCh]) {
        tokens.push({ type: "op", value: normCh });
        i++;
        continue;
      }

      throw new Error("Syntax ERROR");
    }

    return insertImplicitMultiplication(tokens);
  }

  function insertImplicitMultiplication(tokens) {
    const out = [];
    for (let i = 0; i < tokens.length; i++) {
      const curr = tokens[i];
      if (i > 0) {
        const prev = tokens[i - 1];
        const prevEndsValue =
          prev.type === "number" ||
          (prev.type === "paren" && prev.value === ")") ||
          (prev.type === "op" && (prev.value === "!" || prev.value === "%"));
        const currStartsValue =
          curr.type === "number" ||
          curr.type === "func" ||
          (curr.type === "paren" && curr.value === "(");

        if (prevEndsValue && currStartsValue) {
          out.push({ type: "op", value: "×" });
        }
      }
      out.push(curr);
    }
    return out;
  }

  function evaluateExpression(expr) {
    if (!expr || !expr.trim()) return 0;

    // Auto-close unmatched opening parentheses for user convenience
    let openCount = 0;
    for (const ch of expr) {
      if (ch === "(") openCount++;
      if (ch === ")") openCount--;
    }
    let balancedExpr = expr;
    if (openCount > 0) {
      balancedExpr += ")".repeat(openCount);
    } else if (openCount < 0) {
      throw new Error("Syntax ERROR");
    }

    const tokens = tokenize(balancedExpr);
    const outputQueue = [];
    const opStack = [];

    for (let i = 0; i < tokens.length; i++) {
      const tok = tokens[i];

      if (tok.type === "number") {
        outputQueue.push(tok);
      } else if (tok.type === "func") {
        opStack.push(tok);
      } else if (tok.type === "op") {
        let opVal = tok.value;

        // Detect unary minus
        if (opVal === "-") {
          const prev = tokens[i - 1];
          const isUnary =
            !prev ||
            (prev.type === "paren" && prev.value === "(") ||
            (prev.type === "op" && prev.value !== "!" && prev.value !== "%");
          if (isUnary) {
            opVal = "u-";
          }
        }

        const currOp = OPERATORS[opVal];
        while (opStack.length > 0) {
          const top = opStack[opStack.length - 1];
          if (top.type === "func") {
            outputQueue.push(opStack.pop());
          } else if (top.type === "op") {
            const topOp = OPERATORS[top.value];
            if (
              (currOp.assoc === "L" && currOp.prec <= topOp.prec) ||
              (currOp.assoc === "R" && currOp.prec < topOp.prec)
            ) {
              outputQueue.push(opStack.pop());
            } else {
              break;
            }
          } else {
            break;
          }
        }
        opStack.push({ type: "op", value: opVal });
      } else if (tok.type === "paren" && tok.value === "(") {
        opStack.push(tok);
      } else if (tok.type === "paren" && tok.value === ")") {
        let foundLeft = false;
        while (opStack.length > 0) {
          const top = opStack.pop();
          if (top.type === "paren" && top.value === "(") {
            foundLeft = true;
            break;
          }
          outputQueue.push(top);
        }
        if (!foundLeft) throw new Error("Syntax ERROR");
        if (opStack.length > 0 && opStack[opStack.length - 1].type === "func") {
          outputQueue.push(opStack.pop());
        }
      }
    }

    while (opStack.length > 0) {
      const top = opStack.pop();
      if (top.type === "paren") throw new Error("Syntax ERROR");
      outputQueue.push(top);
    }

    // Evaluate RPN
    const stack = [];
    for (const tok of outputQueue) {
      if (tok.type === "number") {
        stack.push(tok.value);
      } else if (tok.type === "op") {
        if (tok.value === "u-") {
          if (stack.length < 1) throw new Error("Syntax ERROR");
          stack.push(-stack.pop());
        } else if (tok.value === "!") {
          if (stack.length < 1) throw new Error("Syntax ERROR");
          stack.push(factorial(stack.pop()));
        } else if (tok.value === "%") {
          if (stack.length < 1) throw new Error("Syntax ERROR");
          stack.push(stack.pop() / 100);
        } else {
          if (stack.length < 2) throw new Error("Syntax ERROR");
          const b = stack.pop();
          const a = stack.pop();
          switch (tok.value) {
            case "+":
              stack.push(a + b);
              break;
            case "-":
              stack.push(a - b);
              break;
            case "×":
            case "*":
              stack.push(a * b);
              break;
            case "÷":
            case "/":
              if (b === 0) throw new Error("Math ERROR");
              stack.push(a / b);
              break;
            case "^":
              if (a === 0 && b < 0) throw new Error("Math ERROR");
              stack.push(Math.pow(a, b));
              break;
            case "√root":
              stack.push(nthRoot(a, b));
              break;
            default:
              throw new Error("Syntax ERROR");
          }
        }
      } else if (tok.type === "func") {
        if (stack.length < 1) throw new Error("Syntax ERROR");
        const x = stack.pop();
        let res;
        switch (tok.value) {
          case "sin":
            res = Math.sin(toRadians(x));
            break;
          case "cos":
            res = Math.cos(toRadians(x));
            break;
          case "tan": {
            if (state.angleMode === "DEG" && Math.abs(((x % 180) + 180) % 180 - 90) < 1e-10) {
              throw new Error("Math ERROR");
            }
            res = Math.tan(toRadians(x));
            break;
          }
          case "asin":
            if (x < -1 || x > 1) throw new Error("Domain ERROR");
            res = fromRadians(Math.asin(x));
            break;
          case "acos":
            if (x < -1 || x > 1) throw new Error("Domain ERROR");
            res = fromRadians(Math.acos(x));
            break;
          case "atan":
            res = fromRadians(Math.atan(x));
            break;
          case "sinh":
            res = Math.sinh(x);
            break;
          case "cosh":
            res = Math.cosh(x);
            break;
          case "tanh":
            res = Math.tanh(x);
            break;
          case "log":
            if (x <= 0) throw new Error("Domain ERROR");
            res = Math.log10(x);
            break;
          case "ln":
            if (x <= 0) throw new Error("Domain ERROR");
            res = Math.log(x);
            break;
          case "sqrt":
            if (x < 0) throw new Error("Domain ERROR");
            res = Math.sqrt(x);
            break;
          case "cbrt":
            res = Math.cbrt(x);
            break;
          case "abs":
            res = Math.abs(x);
            break;
          default:
            throw new Error("Syntax ERROR");
        }
        if (!Number.isFinite(res)) throw new Error("Math ERROR");
        stack.push(res);
      }
    }

    if (stack.length !== 1) throw new Error("Syntax ERROR");
    return cleanFloat(stack[0]);
  }

  // --- Display & UI Sync ---
  function formatExpressionForDisplay(expr) {
    return expr.replace(/nrt/g, "√").replace(/sqrt\(/g, "√(").replace(/cbrt\(/g, "∛(");
  }

  function render() {
    exprDisplay.textContent = formatExpressionForDisplay(state.expression);
    exprDisplay.scrollLeft = exprDisplay.scrollWidth;

    resultDisplay.textContent = state.result;
    resultDisplay.classList.toggle("is-error", state.hasError);

    indShift.classList.toggle("ind-active", state.shiftActive);
    shiftBtn.classList.toggle("shift-active", state.shiftActive);
    calcEl.classList.toggle("shift-mode", state.shiftActive);

    indAngle.textContent = state.angleMode;
    angleBtnLabel.textContent = state.angleMode;

    indMem.classList.toggle("ind-active", state.memory !== 0);
  }

  function clearShift() {
    if (state.shiftActive) {
      state.shiftActive = false;
    }
  }

  function resetAfterError() {
    if (state.hasError) {
      state.expression = "";
      state.result = "0";
      state.hasError = false;
      state.justEvaluated = false;
    }
  }

  function appendToken(token, { startsFresh = false } = {}) {
    resetAfterError();
    if (state.justEvaluated) {
      state.expression = startsFresh ? "" : "Ans";
      state.justEvaluated = false;
    }
    state.expression += token;
  }

  function computeCurrentResult() {
    if (!state.expression.trim()) {
      return state.lastAnswer;
    }
    return evaluateExpression(state.expression);
  }

  // --- Action Dispatcher ---
  function handleAction(action) {
    switch (action) {
      case "shift":
        state.shiftActive = !state.shiftActive;
        render();
        return;

      case "angle-mode":
        state.angleMode = state.angleMode === "DEG" ? "RAD" : "DEG";
        break;

      case "ac":
        state.expression = "";
        state.result = "0";
        state.hasError = false;
        state.justEvaluated = false;
        break;

      case "del":
        resetAfterError();
        if (state.justEvaluated) {
          state.justEvaluated = false;
        }
        // Delete multi-character tokens cleanly
        const multiTokens = [
          "asin(",
          "acos(",
          "atan(",
          "sinh(",
          "cosh(",
          "tanh(",
          "sqrt(",
          "cbrt(",
          "sin(",
          "cos(",
          "tan(",
          "log(",
          "abs(",
          "ln(",
          "Ans",
          "nrt",
        ];
        let deleted = false;
        for (const tok of multiTokens) {
          if (state.expression.endsWith(tok)) {
            state.expression = state.expression.slice(0, -tok.length);
            deleted = true;
            break;
          }
        }
        if (!deleted) {
          state.expression = state.expression.slice(0, -1);
        }
        break;

      case "add":
        appendToken("+");
        break;
      case "sub":
        appendToken("−");
        break;
      case "mul":
        appendToken("×");
        break;
      case "div":
        appendToken("÷");
        break;
      case "dot":
        resetAfterError();
        if (state.justEvaluated) {
          state.expression = "0";
          state.justEvaluated = false;
        }
        state.expression += ".";
        break;
      case "lparen":
        appendToken("(", { startsFresh: true });
        break;
      case "rparen":
        appendToken(")");
        break;
      case "percent":
        appendToken("%");
        break;
      case "factorial":
        appendToken("!");
        break;
      case "square":
        appendToken("^2");
        break;
      case "cube":
        appendToken("^3");
        break;
      case "power":
        appendToken("^");
        break;
      case "nroot":
        appendToken("nrt");
        break;
      case "reciprocal":
        appendToken("^(-1)");
        break;
      case "tenpow":
        appendToken("10^(", { startsFresh: true });
        break;
      case "epow":
        appendToken("e^(", { startsFresh: true });
        break;
      case "sqrt":
        appendToken("sqrt(", { startsFresh: true });
        break;
      case "cbrt":
        appendToken("cbrt(", { startsFresh: true });
        break;
      case "sin":
        appendToken("sin(", { startsFresh: true });
        break;
      case "cos":
        appendToken("cos(", { startsFresh: true });
        break;
      case "tan":
        appendToken("tan(", { startsFresh: true });
        break;
      case "asin":
        appendToken("asin(", { startsFresh: true });
        break;
      case "acos":
        appendToken("acos(", { startsFresh: true });
        break;
      case "atan":
        appendToken("atan(", { startsFresh: true });
        break;
      case "sinh":
        appendToken("sinh(", { startsFresh: true });
        break;
      case "cosh":
        appendToken("cosh(", { startsFresh: true });
        break;
      case "tanh":
        appendToken("tanh(", { startsFresh: true });
        break;
      case "log":
        appendToken("log(", { startsFresh: true });
        break;
      case "ln":
        appendToken("ln(", { startsFresh: true });
        break;
      case "abs":
        appendToken("abs(", { startsFresh: true });
        break;
      case "pi":
        appendToken("π", { startsFresh: true });
        break;
      case "euler":
        appendToken("e", { startsFresh: true });
        break;
      case "ans":
        appendToken("Ans", { startsFresh: true });
        break;
      case "exp":
        resetAfterError();
        if (state.expression === "" || state.justEvaluated) {
          state.expression = "1E";
          state.justEvaluated = false;
        } else {
          state.expression += "E";
        }
        break;
      case "negate":
        resetAfterError();
        if (state.justEvaluated) {
          state.expression = "−Ans";
          state.justEvaluated = false;
        } else if (state.expression.startsWith("−")) {
          state.expression = state.expression.slice(1);
        } else {
          state.expression = "−" + state.expression;
        }
        break;

      // Memory Operations
      case "m-plus":
        try {
          const val = computeCurrentResult();
          state.memory = cleanFloat(state.memory + val);
          state.result = formatNumber(val);
          state.lastAnswer = val;
          state.justEvaluated = true;
          state.hasError = false;
        } catch (err) {
          state.result = err.message;
          state.hasError = true;
        }
        break;
      case "m-minus":
        try {
          const val = computeCurrentResult();
          state.memory = cleanFloat(state.memory - val);
          state.result = formatNumber(val);
          state.lastAnswer = val;
          state.justEvaluated = true;
          state.hasError = false;
        } catch (err) {
          state.result = err.message;
          state.hasError = true;
        }
        break;
      case "mr":
        appendToken(String(state.memory), { startsFresh: true });
        break;
      case "mc":
        state.memory = 0;
        break;

      case "equals":
        if (!state.expression.trim()) break;
        try {
          const value = evaluateExpression(state.expression);
          state.lastAnswer = value;
          state.result = formatNumber(value);
          state.hasError = false;
          state.justEvaluated = true;
        } catch (err) {
          state.result = err.message || "Math ERROR";
          state.hasError = true;
          state.justEvaluated = false;
        }
        break;

      default:
        break;
    }

    clearShift();
    render();
  }

  // --- Event Listeners ---
  calcEl.addEventListener("click", (e) => {
    const btn = e.target.closest("button");
    if (!btn || btn.id === "soundToggle") return;

    playClickSound();

    if (btn.dataset.digit !== undefined) {
      resetAfterError();
      if (state.justEvaluated) {
        state.expression = "";
        state.justEvaluated = false;
      }
      state.expression += btn.dataset.digit;
      clearShift();
      render();
      return;
    }

    const action = state.shiftActive && btn.dataset.shift ? btn.dataset.shift : btn.dataset.action;
    if (action) {
      handleAction(action);
    }
  });

  soundToggleBtn.addEventListener("click", () => {
    state.soundMuted = !state.soundMuted;
    soundToggleBtn.setAttribute("aria-pressed", String(state.soundMuted));
    soundIconOn.classList.toggle("hidden", state.soundMuted);
    soundIconOff.classList.toggle("hidden", !state.soundMuted);
    if (!state.soundMuted) {
      playClickSound();
    }
  });

  // Keyboard Support
  document.addEventListener("keydown", (e) => {
    const key = e.key;
    if (key >= "0" && key <= "9") {
      playClickSound();
      resetAfterError();
      if (state.justEvaluated) {
        state.expression = "";
        state.justEvaluated = false;
      }
      state.expression += key;
      clearShift();
      render();
    } else if (key === ".") {
      playClickSound();
      handleAction("dot");
    } else if (key === "+") {
      playClickSound();
      handleAction("add");
    } else if (key === "-") {
      playClickSound();
      handleAction("sub");
    } else if (key === "*") {
      playClickSound();
      handleAction("mul");
    } else if (key === "/") {
      e.preventDefault();
      playClickSound();
      handleAction("div");
    } else if (key === "(") {
      playClickSound();
      handleAction("lparen");
    } else if (key === ")") {
      playClickSound();
      handleAction("rparen");
    } else if (key === "^") {
      playClickSound();
      handleAction("power");
    } else if (key === "!") {
      playClickSound();
      handleAction("factorial");
    } else if (key === "%") {
      playClickSound();
      handleAction("percent");
    } else if (key === "Enter" || key === "=") {
      e.preventDefault();
      playClickSound();
      handleAction("equals");
    } else if (key === "Backspace") {
      playClickSound();
      handleAction("del");
    } else if (key === "Escape") {
       playClickSound();
      handleAction("ac");
    }
  });

  // Initial Paint
  render();
})();

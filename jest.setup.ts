// Tell React that tests run inside act(), so every test file doesn't have to repeat this flag.
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

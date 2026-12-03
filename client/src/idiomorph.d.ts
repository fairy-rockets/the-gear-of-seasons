// Idiomorph 0.7.4 の npm パッケージには型宣言が含まれない。
declare module 'idiomorph' {
  const Idiomorph: {
    morph(target: Element, content: Element, config: { morphStyle: 'outerHTML' }): Node[] | Promise<Node[]>;
  };
  export default Idiomorph;
}

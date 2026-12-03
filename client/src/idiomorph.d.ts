// Idiomorph 0.7.4 の npm パッケージには型宣言が含まれない。
declare module 'idiomorph' {
  const Idiomorph: {
    morph(target: Element, content: Node[], config: { morphStyle: 'innerHTML' }): Node[] | Promise<Node[]>;
  };
  export default Idiomorph;
}

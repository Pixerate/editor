// jsdom 31.3 implements Element.setPointerCapture / releasePointerCapture and throws NotFoundError
// for any pointer id but its one mouse (pointerId 1), whose buttons it always reports up. Tests drive
// pointers by dispatching synthetic PointerEvents (pointerId 0 and others), which jsdom never sees as
// active, so every captured drag threw. Restore the earlier behaviour, where capture was a no-op.
if (typeof Element !== 'undefined') {
  Element.prototype.setPointerCapture = function setPointerCapture() {};
  Element.prototype.releasePointerCapture = function releasePointerCapture() {};
  Element.prototype.hasPointerCapture = function hasPointerCapture() {
    return false;
  };
}

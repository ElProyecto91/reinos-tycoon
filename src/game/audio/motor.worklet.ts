import { Motor } from './motor';

/** Nodo que toca el motor en el hilo de audio: un tirón del juego no corta el sonido. */
declare const sampleRate: number;
declare const registerProcessor: (name: string, node: unknown) => void;
declare class AudioWorkletProcessor {
  constructor(options?: unknown);
}

class MotorNode extends AudioWorkletProcessor {
  private readonly motor: Motor;

  static get parameterDescriptors() {
    return [
      { name: 'rpm', defaultValue: 1000, minValue: 0, maxValue: 20000, automationRate: 'k-rate' },
      { name: 'gas', defaultValue: 0, minValue: 0, maxValue: 1, automationRate: 'k-rate' },
    ];
  }

  constructor(options: { processorOptions: { layers: ConstructorParameters<typeof Motor>[0]; spec: ConstructorParameters<typeof Motor>[2] } }) {
    super(options);
    this.motor = new Motor(options.processorOptions.layers, sampleRate, options.processorOptions.spec);
  }

  process(_: Float32Array[][], outputs: Float32Array[][], p: Record<'rpm' | 'gas', Float32Array>) {
    this.motor.fill(outputs[0][0], outputs[0][1], p.rpm[0], p.gas[0]);
    return true;
  }
}

registerProcessor('motor', MotorNode);

// No experiments in the browser: every flag is off
export const TargetPopulation = { Team: 'team', Internal: 'internal', Insiders: 'insider', Public: 'public' }
export const getExperimentationServiceAsync = async () => ({
  getTreatmentVariableAsync: async () => undefined,
  isCachedFlightEnabled: async () => false,
  isFlightEnabled: () => false
})

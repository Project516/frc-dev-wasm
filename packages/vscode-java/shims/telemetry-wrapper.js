// Project Manager's telemetry wrapper, which sends nothing. Operations still run, and commands still register.
import * as vscode from 'vscode'

let operations = 0
export const createUuid = () => `operation-${++operations}`
export const instrumentOperation = (_name, operation, thisArg) => (...args) => operation.call(thisArg, createUuid(), ...args)
export const instrumentOperationAsVsCodeCommand = (command, operation, thisArg) => vscode.commands.registerCommand(command, instrumentOperation(command, operation, thisArg))
export const sendInfo = () => undefined
export const sendError = () => undefined
export const sendOperationError = () => undefined
export const sendOperationStart = () => undefined
export const sendOperationEnd = () => undefined
export const setUserError = () => undefined
export const setErrorCode = () => undefined
export const addContextProperty = () => undefined
export const initializeFromJsonFile = async () => undefined
export const dispose = async () => undefined

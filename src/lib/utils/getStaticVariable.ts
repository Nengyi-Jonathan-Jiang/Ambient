const map: Map<string, WeakMap<object, any>> = new Map;
const nullContext: object = new class FunctionStaticNullContext {};

function getCallerName (): string {
    const stack = new Error().stack;
    if (!stack) throw new Error("This is what you get for using black magic");
    const m: RegExpMatchArray | null = stack.match(/^.*:\d+:\d+.*\n(.*)/m);
    if (!m?.[1]) throw new Error("This is what you get for using black magic");
    return m[1].trim();
}

// We pass the result of getCallerName into here instead of calculating it
// within the function because doing it in the function would add another
// element to the call stack, making it harder to extract the function name that
// we actually care about
function getStaticVariableHelper (caller: string): WeakMap<object, any> {
    let result: WeakMap<object, any>;
    if (map.has(caller)) result = map.get(caller)!;
    else map.set(caller, result = new WeakMap);
    return result;
}

/**
 * Access a static variable identified by the specific location in the calling
 * code and an optional context object, using black magic.
 *
 * This incurs the cost of creating an {@link Error} object and capturing the
 * call stack, which may be a problem if called many times in a hot loop
 *
 * @param initial A function used to get the initial value of the variable. This
 *                will only be called once per variable.
 * @param context A context used to further restrict the scope of the static
 *                variable
 */
export function getStaticVariable<T> (
    this: object | void, initial: () => T,
    context ?: object | undefined | null,
): T {
    const caller = getCallerName();
    context ??= this ?? nullContext;
    const m = getStaticVariableHelper(caller);

    let result: T;
    if (m.has(context)) {
        result = m.get(context);
    }
    else {
        console.debug(`Create function static ${ caller } with context`, context);
        m.set(context, result = initial());
    }
    return result;
}

/**
 * See {@link getStaticVariable `getStaticVariable`}. Increment a static
 * variable
 */
export function incrementStaticCounter (
    this: object | void,
    context ?: object | undefined | null,
): number {
    const caller = getCallerName();
    context ??= this ?? nullContext;
    const m = getStaticVariableHelper(caller);

    let result: number;
    if (m.has(context)) {
        result = m.get(context) + 1;
        m.set(context, result);
    }
    else {
        console.debug(`Create function static counter ${ caller } with context`, context);
        m.set(context, result = 0);
    }
    return result;
}
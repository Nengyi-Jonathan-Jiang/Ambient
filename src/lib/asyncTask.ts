// noinspection JSUnusedGlobalSymbols

/**
 * A wrapper around a vanilla {@link Promise} that exposes two new properties:
 * - `isFinished` : Whether the promise has resolved successfully
 * - `value` : The value that the promise resolved with. Attempting to access this when isFinished is false throws an
 * error.
 */
export class AsyncTask<T> implements Promise<T> {
    #value: T | null = null;
    #isFinished: boolean = false;
    #started: boolean = false;

    #start: () => void;
    readonly #internalPromise: Promise<T>;

    /**
     * Creates a task from the promise obtained by executing the given function
     *
     * If given a promise provider, the promise will not be created (and thus execution of the promise won't be started)
     * until the AsyncTask is awaited/thened or {@link AsyncTask.start} is explicitly called
     */
    constructor (promiseProvider: Promise<T> | (() => Promise<T>)) {
        if (typeof promiseProvider != 'function') {
            promiseProvider = (p => () => p)(promiseProvider);
            this.#started = true;
        }

        // #internalPromise will be the one that synchronously initializes #start.
        // The docs at
        //     https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Global_Objects/Promise/Promise
        // imply that the executor is synchronously called. StackOverflow backs this up at
        //     https://stackoverflow.com/questions/68785712/
        // in the question statement. Thus, I am more or less 100% sure that this "dummy" #start is never observed -- it
        // is always immediately (synchronously) overridden by the code in #internalPromise
        this.#start = () => { throw new Error("This should never happen!") };

        this.#internalPromise = new Promise<T>((resolve, reject) => {
            this.#start = () => {
                console.assert(this.#started);
                console.assert(!this.#isFinished);
                this.#start = () => { throw new Error("This should never happen!") };

                try {
                    promiseProvider().then(value => {
                        console.assert(!this.#isFinished);
                        this.#value = value;
                        this.#isFinished = true;
                        resolve(value);
                    }, reject);
                } catch (e) {
                    reject(e);
                }
            }
        });
    }

    /**
     * Creates a task from an executor (see the
     * {@link https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Global_Objects/Promise/Promise|
     * Promise constructor}). If `lazy` is true, `executor` is only
     */
    static fromExecutor<T> (
        executor: (resolve: (value: T | PromiseLike<T>) => void, reject: (reason?: any) => void) => any,
        lazy: boolean = false
    ): AsyncTask<T> {
        return new AsyncTask<T>(lazy ? () => new Promise(executor) : new Promise(executor));
    }

    /**
     * If the task has not started yet, starts the task.
     */
    start () {
        if (this.#started) return;

        this.#started = true;
        this.#start();
    }

    /**
     * Whether the task is finished
     */
    get isFinished (): boolean {
        return this.#isFinished;
    }

    /**
     * The result of the task.
     * If the task is not finished, this throws an error
     */
    get value (): T {
        if (!this.isFinished) {
            throw new Error("Cannot access task result before task is finished")
        }
        return this.#value as T;
    }

    /**
     * Calls the given function when the task completes, or immediately if the task is already completed. Unlike
     * {@link Promise.then}, this resolves synchronously if the task is already complete, and does not try to
     * {@link start `start()`} the task if it hasn't been started yet.
     */
    onFinished (callback: (value: T) => any): void {
        if (this.isFinished)
            callback(this.#value!);
        else
            this.#internalPromise.then(callback);
    }

    // implement the Promise interface

    then<TResult1 = T, TResult2 = never> (
        onfulfilled?: ((value: T) => TResult1 | PromiseLike<TResult1>) | undefined | null,
        onrejected?: ((reason: any) => TResult2 | PromiseLike<TResult2>) | undefined | null
    ): Promise<TResult1 | TResult2> {
        this.start();
        return this.#internalPromise.then(onfulfilled, onrejected);
    }

    catch<TResult = never> (onrejected?: ((reason: any) => (PromiseLike<TResult> | TResult)) | undefined | null): Promise<T | TResult> {
        this.start();
        return this.#internalPromise.catch(onrejected);
    }

    finally (onfinally?: (() => void) | undefined | null): Promise<T> {
        this.start();
        return this.#internalPromise.finally(onfinally);
    }

    [Symbol.toStringTag] = 'AsyncTask';
}

export class AsyncTaskWithDefault<T> extends AsyncTask<T> {
    readonly #defaultValue: T;

    constructor (promiseProvider: Promise<T> | (() => Promise<T>), defaultValue: T) {
        super(promiseProvider);
        this.#defaultValue = defaultValue;
    }

    /**
     * Creates a task from an executor. Equivalent to <code>
     *     new AsyncTaskWithDefault<T>(new Promise(executor), defaultValue)
     * </code>
     */
    static fromExecutorAndDefaultValue<T> (
        executor: (resolve: (value: T | PromiseLike<T>) => void) => any,
        defaultValue: T,
        lazy: boolean = false
    ): AsyncTaskWithDefault<T> {
        return new AsyncTaskWithDefault<T>(lazy ? () => new Promise(executor) : new Promise(executor), defaultValue);
    }

    /**
     * The result of the task.
     * If the task is not finished, returns the default value provided
     */
    get value (): T {
        return this.isFinished ? super.value : this.#defaultValue;
    }
}
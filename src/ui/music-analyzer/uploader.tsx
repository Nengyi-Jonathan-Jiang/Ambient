import { createRef, DetailedHTMLProps, InputHTMLAttributes, LabelHTMLAttributes, useMemo, } from "react";
import { useListenerOnWindow } from "@/lib/react-utils/hooks";

/**
 * Called by {@link `FileUploader`} and {@link `DirUploader`} whenever a new file is ready
 * @param url A blob URL for the file
 * @param onLoad Callback. This should be called when we are done with the blob URL
 * @param fileName The file's name. In `FileUploader`, this does not include the path; in `DirUploader`, this includes
 *                 the relative path from the selected directory
 */
export type FileUploadCallback = (url: string, onLoad: () => void, fileName: string) => any;

/**
 * Called by {@link `DirUploader`} whenever a new directory is ready
 * @param dirName The name of the directory uploaded. This does not include the path.
 * @returns {FileUploadCallback} A {@link FileUploadCallback} that will be called for each individual file in the directory.
 */
export type DirUploadCallback = (dirName: string) => FileUploadCallback;

/**
 * @param {FileUploadCallback} callback Called whenever a new file is uploaded.
 * @param fileTypes A list of the file extensions that can be selected. If this is empty or missing, all file extensions
 *                  are allowed.
 * @param labelProps Props to pass to the label element.
 * @param inputProps Props to pass to the input element.
 */
export function FileUploader ({ callback, fileTypes, labelProps, inputProps }: {
    callback: FileUploadCallback,
    fileTypes?: string[],
    labelProps?: DetailedHTMLProps<LabelHTMLAttributes<HTMLLabelElement>, HTMLLabelElement>,
    inputProps?: DetailedHTMLProps<InputHTMLAttributes<HTMLInputElement>, HTMLInputElement>,
}) {
    const fileTypesString = fileTypes?.join(", ") ?? "";

    const onUpload: UploadEventHandler = useMemo(() => files => {
        if (!files) return;

        if (files.length !== 1) {
            console.warn(`Uploaded wrong number of files: Got ${ files.length } files`);
            return;
        }

        const file: File = files[0];

        if (!fileMatches(file, fileTypes)) {
            console.warn(`Uploaded invalid file "${ file.name }" (allowed extensions: ${ fileTypesString })`);
            return;
        }

        const urlObj = URL.createObjectURL(file);
        callback.call(
            null,
            urlObj,
            () => URL.revokeObjectURL(urlObj),
            file.name,
        );

        return file.name;
    }, [ callback ]);

    return <UploaderBase onUpload={ onUpload } labelProps={ labelProps }
                         inputProps={ { ...inputProps, accept: fileTypesString } }/>
}

/**
 * @param {DirUploadCallback} callback Called whenever a new directory is uploaded.
 * @param fileTypes A list of the file extensions to filter for. If this is empty or missing, all file extensions are
 *                  allowed.
 * @param labelProps Props to pass to the label element.
 * @param inputProps Props to pass to the input element.
 */
export function DirUploader ({ callback, fileTypes, labelProps, inputProps }: {
    callback: DirUploadCallback,
    fileTypes?: string[],
    labelProps?: DetailedHTMLProps<LabelHTMLAttributes<HTMLLabelElement>, HTMLLabelElement>,
    inputProps?: DetailedHTMLProps<InputHTMLAttributes<HTMLInputElement>, HTMLInputElement>,
}) {
    const onUpload: UploadEventHandler = useMemo(() => _files => {
        if (!_files) return;

        if (!_files.length) {
            console.warn(`Got empty directory`);
            return;
        }

        let files = Array.from(_files);

        const dirname = files[0].webkitRelativePath.includes('/')
            ? files[0].webkitRelativePath.split('/')[0]
            : '';
        if (!files.every(i => i.webkitRelativePath.startsWith(`${ dirname }/`))) {
            console.warn(`Not all file paths start with dirname ${ dirname }; be careful!`);
        }

        const fCallback = callback.call(null, dirname);

        for (const file of files) {
            if (!fileMatches(file, fileTypes)) continue;

            const urlObj = URL.createObjectURL(file);
            fCallback.call(
                null,
                urlObj,
                () => URL.revokeObjectURL(urlObj),
                file.webkitRelativePath.substring(dirname ? dirname.length + 1 : 0),
            );
        }

        return dirname
    }, [ callback, fileTypes ]);

    return <UploaderBase
        onUpload={ onUpload }
        labelProps={ labelProps }
        inputProps={ { ...inputProps, multiple: true, webkitdirectory: '' } }
    />
}

type UploadEventHandler = (files: ArrayLike<File> | null) => string | null | undefined;

function UploaderBase ({ onUpload, labelProps, inputProps }: {
    onUpload: UploadEventHandler,
    labelProps?: DetailedHTMLProps<LabelHTMLAttributes<HTMLLabelElement>, HTMLLabelElement> | Record<string, string>,
    inputProps?: DetailedHTMLProps<InputHTMLAttributes<HTMLInputElement>, HTMLInputElement> | Record<string, string>,
}) {
    const labelRef = createRef<HTMLLabelElement>();

    const _onUpload: UploadEventHandler = useMemo(() => (...args) => {
        const newLabelText = onUpload(...args);
        if (labelRef.current && newLabelText !== null && newLabelText !== undefined)
            (labelRef.current!.firstChild as Text).textContent = newLabelText;
    }, [ onUpload ])

    useListenerOnWindow({ listenerType: 'dragover', listener: dragoverHandler });
    useListenerOnWindow({
        listenerType: 'drop', listener: useMemo(() => (e: DragEvent) => {
            if (!e.dataTransfer) return;
            const files = [ ...e.dataTransfer.items ]
                .map(i => i.getAsFile())
                .filter((i): i is File => i !== null);

            if (files.length) {
                e.preventDefault();
                _onUpload(files);
            }
        }, [ _onUpload ])
    });

    return <label { ...labelProps } ref={ labelRef }>
        Upload <input { ...inputProps } type="file" onChange={ e => _onUpload(e.target.files) }/>
    </label>;
}

function fileMatches (file: File, fileTypes: string[] = []) {
    return !fileTypes.length || fileTypes.some(s => file.name.endsWith(`.${ s }`));
}

function dragoverHandler (e: DragEvent) {
    if (!e.dataTransfer) return;
    const items = [ ...e.dataTransfer.items ]
        .filter(i => i.kind === "file");
    if (items.length) {
        e.preventDefault();
        e.dataTransfer.dropEffect = 'copy';
    }
}

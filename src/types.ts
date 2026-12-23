export type HttpMethod = 
| "GET"
| "POST"
| "PUT"
| "PATCH"
| "DELETE"
| "HEAD"
| "OPTIONS"

export interface HttpRequest {
    name: string;
    method: HttpMethod;
    url: string;
    headers : Record<string , string>;
    body? : string;
    variables : string[];
    line : number;
}

export interface HttpFile {
    file : string;
    variables : Record<string, string>
    requests: HttpRequest[];
}